import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { clients, suppliers } from "@/modules/parties/schema";

// ---------------------------------------------------------------------------------------------
// Accounts: double-entry books per entity (see docs/finance-accounts.md)
// ---------------------------------------------------------------------------------------------
export const accountTypeEnum = pgEnum("account_type", ["asset", "liability", "fund", "income", "expense"]);

export const voucherTypeEnum = pgEnum("voucher_type", ["receipt", "payment", "contra", "journal", "sales", "purchase"]);

/** Chart of accounts. Codes are the same across entities (consolidation matches on code). */
export const accounts = pgTable(
  "accounts",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 12 }).notNull(),
    name: text("name").notNull(),
    nameLocal: text("name_local"),
    type: accountTypeEnum("type").notNull(),
    /** heading the account is shown under in statements (e.g. "Cash & bank", "Stock") */
    groupName: text("group_name").notNull(),
    /** cash / bank accounts: selectable in the money forms */
    isCash: boolean("is_cash").notNull().default(false),
    /** fixed role used by automatic postings (e.g. "sales", "creditors"); null = user account */
    systemKey: varchar("system_key", { length: 40 }),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by").notNull().default("system"),
    updatedBy: text("updated_by").notNull().default("system"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("accounts_org_code_uq").on(t.orgId, t.code),
    uniqueIndex("accounts_org_key_uq").on(t.orgId, t.systemKey),
  ],
);

/**
 * A voucher = one balanced entry (Σ debit = Σ credit, checked on posting). Never edited or
 * deleted: a correction is a reversing voucher (reverses_id) and the original is marked.
 */
export const vouchers = pgTable(
  "vouchers",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** RV / PV / CV / JV / SV / PU - FY - running number */
    voucherNo: varchar("voucher_no", { length: 40 }).notNull(),
    type: voucherTypeEnum("type").notNull(),
    voucherDate: date("voucher_date").notNull(),
    narration: text("narration").notNull(),
    /** what created it: manual, sales_day, grn, production, writeoff, adjustment */
    source: varchar("source", { length: 20 }).notNull().default("manual"),
    /** e.g. the sales day / receipt / stock document number */
    sourceRef: varchar("source_ref", { length: 60 }),
    /** party for receipts / payments (donor name, payee) — printed on the receipt */
    partyName: text("party_name"),
    partyPan: varchar("party_pan", { length: 10 }),
    /** cheque / UPI / transaction reference */
    instrumentRef: varchar("instrument_ref", { length: 60 }),
    reversesId: integer("reverses_id"),
    reversedById: integer("reversed_by_id"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("vouchers_org_no_uq").on(t.orgId, t.voucherNo),
    index("vouchers_org_date_idx").on(t.orgId, t.voucherDate),
    index("vouchers_source_idx").on(t.orgId, t.source, t.sourceRef),
  ],
);

export const voucherLines = pgTable(
  "voucher_lines",
  {
    id: serial("id").primaryKey(),
    voucherId: integer("voucher_id")
      .notNull()
      .references(() => vouchers.id),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id),
    debit: numeric("debit", { precision: 14, scale: 2 }).notNull().default("0"),
    credit: numeric("credit", { precision: 14, scale: 2 }).notNull().default("0"),
    /** vendor sub-ledger (on the Sundry creditors account) */
    supplierId: integer("supplier_id").references(() => suppliers.id),
    /** client sub-ledger (on the Sundry debtors account) */
    clientId: integer("client_id").references(() => clients.id),
    note: text("note"),
  },
  (t) => [
    index("vlines_voucher_idx").on(t.voucherId),
    index("vlines_account_idx").on(t.accountId),
    check("vline_one_side", sql`(${t.debit} >= 0 and ${t.credit} >= 0 and (${t.debit} = 0) <> (${t.credit} = 0))`),
  ],
);

/** Books are locked up to this date (inclusive): nothing can be posted on or before it. */
export const periodLocks = pgTable("period_locks", {
  orgId: integer("org_id")
    .primaryKey()
    .references(() => organizations.id),
  lockedUpTo: date("locked_up_to").notNull(),
  lockedBy: text("locked_by").notNull(),
  lockedAt: timestamp("locked_at", { withTimezone: true }).notNull().defaultNow(),
});
