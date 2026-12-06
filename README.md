# Temple ERP (Projections · Sales · Inventory · Purchases · Accounts)

A small ERP for temples under the Endowments Department (and similar businesses). One Executive Officer (EO) can run **several temples / entities**, each with its own items, prices, stock, books and users, and see them **side by side or consolidated**. Screens are in English + Telugu, and paper sheets (projections, daily sales) can be **photographed instead of typed**.

## Run it

```bash
npm install
npm run dev            # http://localhost:3000
```

No database setup is needed in development. An embedded Postgres (PGlite) is created in `./.data/db`, and migrations run automatically. For production, set `DATABASE_URL` in `.env.local` (Supabase or any Postgres).

**Logins** (with `AUTH_REQUIRED=true`; in development you can also switch users from the header):

| User | Password | Role: what they can do |
| --- | --- | --- |
| `admin` | `admin123` | Administrator (super user): everything, including users, user groups and module access, entities, settings and final approval; own changes take effect at once |
| `officer` | `test1234` | Executive Officer: **final approval authority**; all modules and reports; own changes take effect at once |
| `accountant` | `test1234` | Accountant: money entries, books, payments (dues), clients, statements, all reports |
| `clerk` | `test1234` | Data entry: daily sales, projections, stock, receipts; can *request* master changes and reopening a day |
| `auditor` | `test1234` | Viewer: read-only everything, including the books and the approval history |

**Demo data:** the two demo temples already have about 6 months of history, covering sales, purchases, donations, kitchen use, bank deposits, salaries and vendor payments. To fill a new entity, call `POST /api/admin/demo-history {"orgId": N}` (development only).

## Main menu: where to find things

The menu is grouped the way the work is done. Each person sees only what their role allows, and
**Home** opens the first screen they can use (the EO gets the dashboard, counter staff get daily sales).

| Menu | Inside | What it's for |
| --- | --- | --- |
| **Home** | Dashboard | EO review by day / week / month / year, for one temple or all. Headline tiles, trends, best sellers, "needs attention". Every chart has a table view, CSV export and print. |
| **Sales ▾** | Daily sales · Monthly projections | One sheet per day (rate from the price master; 📷 read a paper sheet, 🖨 print sheets). Closing a day takes stock out (FEFO) and posts the sale to the books. Projections: monthly estimate per product, typed or read from the printed form. |
| **Stock ▾** | Stock & batches · Recipes (BOM) | Stock by product or batch/expiry; production (uses materials by recipe), issue, adjust, write off expired. Recipes with versions and wastage %. |
| **Purchases ▾** | What to buy · Purchase orders · Material receipts · Vendors | Buying plan from projection × recipe − stock; POs on WhatsApp; receipts from vendors or donors. |
| **Accounts ▾** | Cash & bank · Day book · Statements · Chart of accounts | Double-entry books (see below). |
| **Payments ▾** | Dues dashboard · To receive (Received) · To pay (Paid) · Clients | Dues by due date with **due life** (term, days left / late, aging 1–30 / 31–60 / 61–90 / 90+), part or full payments straight into the books, WhatsApp reminders to clients. |
| **Reports** | | Monthly / quarterly / yearly tables with CSV and print. |
| **Approvals** | Waiting for me · My requests · All requests | Change requests with what changes (now → proposed), why, and the approval flow; the 🔔 bell shows what needs attention. |
| **Setup ▾** | Products · Selling prices · Raw materials · Packing materials · Units · Storage places · Vendors · Clients · Users & roles · Access by module · Temples / entities · Settings | Master data, people and access, temple branding. |

## Approvals: the Executive Officer is the final authority

- **Controlled changes:** every add / change / delete in master data (products, materials, units, categories, storage, vendors, clients, prices, recipes, chart of accounts), and every change to something already final: reopening a closed day or a submitted month, cancelling / changing a sent purchase order, cancelling a posted entry, unlocking closed books, cancelling a due or moving its due date.
- **The Administrator is a super user**: their changes take effect at once (recorded in the history), and they can also approve requests. User and access administration never needs the EO's approval.
- **Anyone else's change becomes a request** ("Sent to the Executive Officer for approval"); nothing changes until the EO approves. Reopening and cancelling ask for a reason.
- **The EO** sees the number on the 🔔 bell, opens **Approvals → Waiting for me**, sees the record *now → proposed* (changes highlighted), the reason, the approval flow and earlier requests for the same record, and presses **Approve** (applied at once) or **Reject** (with a note).
- **The requester** sees the decision on their bell and under **My requests**; they can withdraw a waiting request.
- **Safeguards:** nobody approves their own request; one open request per record; if the record changed after the request, approval fails instead of overwriting. The EO's own changes take effect at once and are still recorded. Nothing is ever deleted from the history.

## Payments: dues to pay and to receive

- **To receive:** pick a client (Clients tab), say what it's for and which income it is, the amount, bill date and due date (suggested from the client's usual days to pay). It is added to the client's account in the books.
- **To pay:** pick a vendor; either an expense (electricity, repairs…) or "goods already received" (the material receipt already put it in the books, so it is only tracked).
- **Dues dashboard** (opens first): to receive / overdue from clients, to pay / overdue to vendors, net position, aging and the next 4 weeks for both side by side, clients and vendors ranked by overdue (click a name for its dues; WhatsApp reminder), and the overdue list, latest first. Every chart has a table view and CSV.
- **Due life** shows the term, how many days are left or how late it is, and the aging bucket; the tiles show total, overdue and due in the next 7 days.
- **Record a payment** (part or full) from / into cash or bank: it posts the payment / receipt voucher and updates the balance. Cancelling a due (only if nothing was paid) or moving its due date needs the EO's approval.

## Access by module (Setup → Access by module)

Roles are the **user groups**. The Administrator sets, for each module and each group, **No access / View only / Full access**, or ticks several groups and applies one module setting to all of them. Fine-grained switches stay under *Roles / user groups* (shown as "Custom" in the grid).

## Accounts: how it works

The design follows standard practice for Indian trusts and temples. See `docs/finance-accounts.md` for the reasons behind each choice.

- **Double entry, accrual basis, Indian financial year (Apr–Mar)**, with a separate set of books per entity. The chart of accounts uses the same codes for every entity, so the EO can see them side by side.
- **Most entries are automatic** and posted in the same transaction as the operation:
  - Closing a sales day → *Dr Cash at counter / Cr Prasadam sales*. Reopening the day reverses it.
  - A material receipt from a vendor → *Dr Stock / Cr Vendor (creditor)*. From a donor → *Cr Donations in kind*.
  - Production, issue, expiry write-off and stock count → *Dr Materials consumed / Wastage / Count difference, Cr Stock*, at purchase cost.
- **Four simple money forms** (Accounts → Cash & bank). Each prints a voucher or receipt with the amount in words:
  - **Money received**: hundi, donations (donor name and PAN for 80G), seva, interest…
  - **Money paid**: a vendor's bill (it reduces what we owe), or an expense.
  - **Cash ↔ bank**: deposits and withdrawals.
  - **Adjustment**: a free journal for the accountant.
- **Nothing is edited or deleted.** A wrong entry is cancelled with a reversing entry, so the audit trail stays complete. The EO can **lock the books** up to a date after the audit.
- **Statements** (per temple, or all temples side by side with a total), each with CSV and print:
  - Income & Expenditure
  - Receipts & Payments
  - Balance sheet (accumulated surplus goes to the general fund)
  - Trial balance
  - Ledger / cash book / bank book with a running balance
  - Vendor outstanding with ageing (0–30 / 31–60 / 61–90 / 90+ days)

## Paper → data (projections and daily sales)

1. **Printed form (default: no AI, free, works offline).** The app prints A4 sheets with the items pre-printed, a QR code (it says which temple, which sheet and which date) and corner squares. In the browser, a photo is read like this: QR → corners → each box → digits, using a small built-in digit model. Unclear digits are highlighted amber and must be confirmed before submitting.
2. **AI fallback (free-form sheets only).** "Read with AI" sends the photo to a vision model through OpenRouter or Groq. Every AI row is marked for review.

API keys go in `.env.local`, which is git-ignored. They are never sent to the browser.

```
OPENROUTER_API_KEY=sk-or-...
GROQ_API_KEY=gsk_...        # optional
OCR_PROVIDER=openrouter     # or groq
```

To compare AI models on your own sheets, run `npm run ocr:bakeoff -- ./samples`. The folder holds a `sheetN.jpg` and a `sheetN.json` answer key for each sheet.

## Rules the system enforces (browser **and** server)

- **Quantities:** more than 0 and at most 10,000, with 2 decimals at most; whole numbers only for units without decimals. Totals are always per unit.
- **Master data** that has been used is deactivated, never deleted. Every create or change records who made it and when.
- **Prices:** a revision applies from its effective date. Past and current prices can't be changed, but future ones can be withdrawn.
- **Stock:** goes out FEFO (earliest expiry first) and never uses a batch received after the date. Expired stock can't be issued.
- **Offline:** changes made without internet are queued and replayed safely; each action runs exactly once, even if retried.
- **Entities:** each one's data is fully separate. A user only sees the entities they have access to.

## Code map

Business modules live in `modules/<name>/` and talk only through their public entries
(`index.ts` = server API, `client.ts` = screens and helpers, `schema.ts` = tables). See
**[docs/architecture.md](docs/architecture.md)** for the module map, the rules (enforced by
`tests/unit/architecture.test.ts`), events, and the security baseline.

| Path | What |
| --- | --- |
| `modules/platform` | Kernel: DB, tenancy, validation, errors, uploads, i18n, event contract |
| `modules/identity` · `approvals` | Users, user groups, module access · maker → EO approval workflow |
| `modules/parties` · `catalog` · `pricing` · `bom` | Vendors and clients · items and units · prices · recipes |
| `modules/inventory` · `planning` · `sales` · `procurement` | Stock · projections · daily sales · buying |
| `modules/finance` · `payments` | Books: ledger, posting rules (listen to events), statements · dues to pay / receive |
| `modules/insights` · `shell` · `onboarding` | Dashboard and reports · header and menu · start-up and new temples |
| `app/` | Pages and API routes (composition root); `app/api/_ports.ts` wires ports; `app/api/_approvals.ts` lists the controlled changes |
| `db/schema.ts`, `db/migrations/*` | Drizzle (the schema file collects each module's `schema.ts`) |

## Tests

```bash
npm test               # unit tests, incl. the architecture (module-boundary) test
npm run test:e2e       # browser tests (entry, photo reading, masters, accounts)
npm run typecheck && npm run lint && npm run build
```

## Known limits / next steps

- GST and TDS are not computed automatically: the accounts exist, and the accountant records them with an Adjustment. Bank reconciliation, budgets and fixed-asset depreciation are phase 2 (`docs/finance-accounts.md`).
- The 80G text on donation receipts is generic. Before issuing real 80G receipts, add the temple's 80G registration number to the receipt (`app/accounts/voucher/[id]/page.tsx`; a Settings field is a small next step).
- The digit model should be validated on about 20 real filled forms. Telugu UI text should be reviewed by a native speaker.
- The voucher numbers on demo history are not in date order, because the demo money entries were added after the history. Real use numbers vouchers as they are entered.
