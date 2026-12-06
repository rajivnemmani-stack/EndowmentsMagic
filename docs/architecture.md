# Architecture: modules and their boundaries

The app is a **modular monolith**: one deployable Next.js app split into business modules under
`modules/`, each owning its tables, rules and screens. Boundaries are enforced by
`tests/unit/architecture.test.ts`, which runs with `npm test`, so a wrong import fails the build.

## Module map (lower modules never depend on higher ones)

| Module | Owns | May use |
| --- | --- | --- |
| `platform` | Kernel: DB connection, tenancy (organizations), document numbers, exactly-once keys, validation, errors, HTTP helpers, uploads, rate limit, i18n, offline outbox, domain-event **contract** | — |
| `identity` | Users, roles (user groups), permissions and module-wise access, sessions, sign-in, route guard | platform |
| `approvals` | Maker–checker workflow: change requests, approval flow (audit trail), notifications | platform, identity |
| `parties` | Vendors, clients | platform, identity |
| `catalog` | Items, units, categories, storage places, presets, item-name matching | platform, identity, parties |
| `pricing` | Selling prices with effective dates | platform, identity, catalog |
| `bom` | Recipes (versioned), material maths | platform, identity, catalog |
| `capture` | Printed forms, photo reading (browser), AI fallback | platform, catalog |
| `finance` | Chart of accounts, vouchers, period lock, statements, **posting rules** | platform, identity, parties |
| `events` | The event bus (which modules listen) | platform, finance |
| `payments` | Dues to pay / to receive, due dates and due life, part / full settlement | platform, identity, parties, finance |
| `inventory` | Batches (with cost and expiry), stock ledger, FEFO, production | platform, identity, catalog, bom, events |
| `planning` | Monthly projections | platform, identity, catalog, pricing, capture |
| `sales` | Daily sales sheets | platform, identity, catalog, pricing, inventory, events, capture |
| `procurement` | Buying plan, purchase orders, material receipts, donors | platform, identity, catalog, parties, bom, planning, inventory, events, capture |
| `shell` | Header, grouped main menu, notification bell, page frame | platform, identity, approvals |
| `insights` | Dashboard and reports (read-only) | all business modules |
| `onboarding` | Start-up, new entities, copying a setup, demo data, entity settings | all |

`app/` is the **composition root**: pages and API routes wire modules together. For example,
`app/api/_ports.ts` hands inventory's "production runs" to the recipe screens.

## Rules

1. **Public entries only.** Another module imports `@/modules/x` (server API, marked `server-only`),
   `@/modules/x/client` (screens, types, pure helpers) or `@/modules/x/schema` (tables). Never deep
   files. Inside a module, use relative imports.
2. **Each module owns its tables, for writing *and* reading.** Only the owner inserts, updates or
   deletes its rows, and other modules read its data through its published read model, never its
   tables:

   | Owner | Read model (server API) |
   | --- | --- |
   | `catalog` | `itemFacts(db, orgId, { ids?, type?, names? })`, `lockItems(tx, ids)`, `getItem`, `itemNames` |
   | `parties` | `partyFacts(db, orgId, "supplier" \| "client", ids)`, `partyFact(...)` |
   | `finance` | `accountFacts(db, orgId, ids)`, `voucherNumbers(db, orgId, ids)` |
   | `inventory` | `lotFacts(db, ids)`, `usableStock`, `availability` |

   Each takes an executor (`db` or an open transaction), so callers stay atomic, and returns plain
   facts, so the owner can change its tables freely. Lists fetch their rows first, then all the
   names they need from the owners **in parallel** (`Promise.all`), one query per owner.
   Exceptions: `schema.ts` files may reference foreign tables (foreign keys keep the data
   consistent), and the reporting read side (`insights`) and start-up / demo data (`onboarding`)
   may read across. The test checks Drizzle imports *and* table names inside raw SQL.
3. **Upward needs go through events or ports**, never imports:
   - *Events* (`platform/events.ts` → `modules/events`): `sales.day_closed`, `sales.day_reopened`,
     `procurement.goods_received`, `inventory.materials_out`. Finance listens and posts vouchers
     **in the same transaction**, so stock and books can't disagree. Adding a listener means adding
     it to the bus list; publishers don't change (open/closed).
   - *Ports* (dependency inversion): the catalog asks "were decimals recorded for this item?"
     through `FractionalQuantityCheck`, and recipes ask "how many production runs used this
     version?" through `RecipeRuns`. Lower modules declare the question; higher modules answer it;
     `app/api/_ports.ts` connects them.
4. **"Is this item used?"** is answered from the database's own foreign keys
   (`catalog/usage.ts`), so a new module that refers to items is covered without code changes.
5. **Start-up** (`instrumentation.ts` → `onboarding.bootstrap`) makes sure every entity has its
   roles and chart of accounts. An empty database gets:
   - in development: the demo temple;
   - in production: one entity and an `admin` who must change their password at first sign-in
     (`BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ENTITY_NAME`; `BOOTSTRAP_DEMO=true` for a training
     server).

   The build never opens the database.

## Design principles in this codebase

The code is functional TypeScript (modules of functions and plain data), not class hierarchies, so
SOLID is applied at the module level:

- **Single responsibility:** one business capability per module; inside it, one concern per file
  (e.g. `payments/due-life.ts` is pure maths, `dues.ts` the use cases, `ui/` the screens).
- **Open / closed:** new behaviour is added by registering, not editing: event listeners
  (`modules/events`), controlled changes (`app/api/_approvals.ts`), menu entries, chart rows.
- **Liskov:** every executor (`db` or transaction) is interchangeable for every read model.
- **Interface segregation:** read models return small purpose-built facts (`ItemFact`,
  `PartyFact`), not whole rows; client and server entries are separate (`client.ts` / `index.ts`).
- **Dependency inversion:** lower modules declare ports (`FractionalQuantityCheck`, `RecipeRuns`);
  higher modules implement them; `app/api/_ports.ts` wires them.

## Approval workflow (maker → Executive Officer)

Every **master change** (items, units, categories, storage places, vendors, clients, selling prices,
recipe activation / retirement / deletion, chart of accounts) and every **change to something already
final** (reopening a closed sales day or a submitted month, cancelling / closing a sent purchase order or
changing it, cancelling a posted entry, unlocking closed books, cancelling a due or moving its due date)
goes through `approvals`:

- The business modules know nothing about it. `app/api/_approvals.ts` lists each controlled change as an
  *action*: how to describe it (before → after, in words) and how to apply it **through the owning
  module's own function**, so one writer per table and all business rules still hold.
- A maker's change becomes a pending request (202 + toast); nothing changes until the final authority
  (`approvals.decide`, the Executive Officer) approves it. Reject needs a note. Nobody decides their own
  request; one open request per record; the maker can withdraw.
- The EO's and the Administrator's (super user) own changes take effect at once and are recorded as
  approved (complete audit trail).
- On approval the record is described again: if someone changed it meanwhile, the request fails
  ("changed in between") instead of overwriting. If the change's own rules refuse it now, the request
  fails with that reason and the maker is told.
- Drafts and new transactions (saving a draft, closing a day, posting a receipt, recording a due or a
  payment) are not controlled: they don't change anything final.
- The bell polls `/api/approvals/summary` once a minute (only while the window is visible) and at once
  after a change is sent or decided. User administration (users, roles, module access, entities,
  settings) belongs to the Administrator and is not part of the workflow. The Administrator is the super
  user and holds every permission, including final approval.

## Payments (dues)

A due is a bill to pay (vendor) or an amount to receive (client) with a bill date and a due date.
Recording it posts to the vendor / client sub-ledger (Sundry creditors / Sundry debtors); a vendor bill
for goods already received is tracked without a second entry. Each part or full payment is a payment /
receipt voucher in the same transaction, and the due row is locked while it is settled. "Due life" is the
term, days left or late, and the aging bucket (`payments/due-life.ts`, unit-tested).

## Security baseline

- Every API route goes through `guarded` / `open`: a same-origin check on writes (CSRF), then a
  permission check. Inputs are parsed with zod.
- Request bodies are size-capped while they are read: 1 MB for JSON, 10 MB for photos. The type
  of an uploaded photo is decided from its bytes, not from what the browser claims.
- Sign-in:
  - per-account lockout in the database, plus a bounded per-address limit;
  - the same timing for unknown users;
  - the session token lives in an httpOnly, SameSite cookie (Secure in production);
  - the redirect after sign-in accepts only same-site paths.
- Headers on every response:
  - CSP;
  - `frame-ancestors 'none'` and `X-Frame-Options: DENY`;
  - `nosniff`;
  - referrer and permissions policy;
  - HSTS in production.
- Logo and banner addresses accept only `https://` or site paths, so they can't inject into CSS
  or HTML. AI-provider errors are logged on the server and never shown to the browser.
- `npm audit` reports 0 vulnerabilities; dev-tool esbuild is pinned via `overrides`.

## Resource hygiene

- One database pool per process, reused across hot reloads. The rate-limit table is bounded
  (10,000 keys).
- Screens remove every listener and timer when they close (`useDismiss`, effect clean-ups).
  Autosave retries stop when the screen closes (the local draft keeps the edits). Photo previews
  are released (`useObjectUrl`).
- Independent reads run in parallel (`Promise.all`): dashboard, statements, reports, setup screen.
