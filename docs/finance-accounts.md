# Finance & Accounts — design

Audience: the EO, the accountant and the auditor. Written for people who are **not** accountants.

## The approach in one paragraph

Every rupee that moves is recorded **twice**: where it came from and where it went
(double-entry bookkeeping, the method used by every bank, company and audited trust).
Each temple / entity keeps its **own books**. Most entries are made **automatically** by
the screens people already use — closing a day's sales, receiving goods, writing off
expired stock — so nobody has to "do accounts" twice. Money that moves outside those
screens (hundi, cash donations, salaries, electricity, paying vendors, bank deposits) is
entered on four simple forms. Posted entries are **never edited or deleted**; a mistake is
corrected by a reversing entry, so the audit trail is complete.

## Why these choices (industry practice)

| Practice | What it means here |
|---|---|
| Double entry; every voucher balances | The system refuses a voucher whose debits ≠ credits. |
| Accrual basis, Indian FY (1 Apr – 31 Mar) | Income/expense is recorded when it happens (sale closed, goods received), not when cash moves. |
| Non-profit statements | A temple prepares an **Income & Expenditure account** (not "Profit & Loss"), a **Receipts & Payments account**, and a **Balance Sheet** with **Funds** instead of capital. |
| Immutable postings + reversal | Matches the audit-trail expectation of Indian auditors (ICAI) and the Companies (Accounts) Rules' "edit log" principle. |
| Control account + sub-ledger | One "Sundry creditors (vendors)" account in the ledger; each line carries the vendor, giving vendor-wise balances and ageing. |
| Period lock | After a month is checked, it is locked; nothing can be posted into it (re-open needs `accounts.close`). |
| Segregation of duties | Clerks record operations; the accountant posts money vouchers; the EO / admin locks periods; the auditor only views. |
| Separate books per entity, consolidated view | Each temple has its own ledger; the EO sees each one and a consolidated statement (same chart of accounts codes across entities). |
| Materials at cost | Purchased materials are stock (an asset) until used; when used in production or written off, their cost becomes an expense (lot-wise, at the rate they were bought). |

## Chart of accounts (seeded for every entity, editable)

Codes group naturally: 1xxx assets · 2xxx liabilities · 3xxx funds · 4xxx income · 5xxx expenses.

- **Assets** — Cash at prasadam counter, Cash in office (main cash), Bank account(s),
  Stock: raw materials, Stock: packing materials, Advances to vendors, Deposits.
- **Liabilities** — Sundry creditors (vendors), TDS payable, Other payables.
- **Funds** — General fund, Corpus / endowment fund (earmarked donations), Opening balance difference.
- **Income** — Prasadam sales, Hundi collections, Donations (cash/bank), Donations in kind,
  Seva / pooja tickets, Interest, Rent, Other income.
- **Expenses** — Materials consumed in production, Expired / wasted stock, Stock count
  differences, Salaries & wages, Pooja materials, Electricity & water, Repairs &
  maintenance, Bank charges, Statutory contributions (Endowments Dept.), Other expenses.

## What posts automatically

| When this happens | Entry (debit → credit) |
|---|---|
| A sales day is **closed** | Cash at counter → Prasadam sales (day total) |
| A closed day is **reopened** | the day's entry is reversed |
| Goods received **from a vendor** (with or without PO) | Stock (raw / packing) → Sundry creditors [vendor] |
| Goods received **as a donation** | Stock → Donations in kind (estimated value) |
| Materials **used in production** | Materials consumed → Stock (at the lots' purchase rates) |
| Expired stock **written off** | Expired / wasted stock → Stock (at cost) |
| Stock **count corrected** | Stock count differences ↔ Stock (at cost) |

Finished prasadam is not carried as a separate stock value (it is sold within days); its
material cost is expensed when made. This is the usual simplification for short-shelf-life goods.

## The four money forms (for people, not accountants)

1. **Money received** — hundi, donation, seva tickets, interest… → into cash or bank. Donations can print a receipt (with PAN for 80G).
2. **Money paid** — pay a vendor (shows what is owed) or an expense (salary, electricity…) → from cash or bank.
3. **Cash ↔ bank** — deposit counter cash into the bank, or withdraw cash.
4. **Adjustment** (accountant only) — a free journal with any balanced lines.

## Reports (each entity, or all entities side by side for the EO)

- Day book · Cash book · Bank book · Ledger of any account
- Trial balance
- Income & Expenditure account (period)
- Receipts & Payments account (period)
- Balance sheet (as on a date)
- Vendor outstanding with ageing (0–30 / 31–60 / 61–90 / 90+ days)

All exportable to Excel (CSV) and printable; dates by FY / quarter / month.

## Permissions

| Permission | Who (default) |
|---|---|
| `accounts.view` — see books and reports | Administrator, EO, Accountant, Auditor |
| `accounts.post` — money forms and adjustments | Administrator, EO, Accountant |
| `accounts.close` — lock / unlock periods, edit chart of accounts | Administrator, EO |

A new built-in role **Accountant** is added.

## Later (phase 2, once phase 1 is in use)

Budget vs actual (Endowments budget heads) · bank reconciliation (import statement) ·
TDS on vendor payments · GST (if any taxable supplies) · fixed assets & depreciation ·
hundi counting sheet with denomination-wise cash · approval (maker–checker) for
payments above a limit · inter-entity transfers.

## Implementation status (Dec 2026)

Built: chart of accounts (seeded per entity, editable; "auto" accounts protected); automatic postings from sales days, material receipts (vendor / donor) and stock movements (at purchase cost), self-correcting (reopened days are reversed); the four money forms with printable receipt / voucher; reversal-only corrections; period lock; day book; ledger / cash book / bank book; trial balance; Income & Expenditure; Receipts & Payments; balance sheet; vendor outstanding with ageing; money-donations (80G) list in Reports. Every statement works for one entity or all entities side by side. Still phase 2: GST/TDS automation, bank reconciliation, budgets, fixed assets & depreciation, Form 10BD export file.
