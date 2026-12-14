import { sql } from "drizzle-orm";
import { check, date, index, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { clients, suppliers } from "@/modules/parties/schema";
import { accounts, vouchers } from "@/modules/finance/schema";

// ---------------- payment dues ----------------
/**
 * A due: money we must pay a vendor by a date ("to pay"), or money a client must pay us
 * ("to receive"). Recording it puts it in the books (vendor / client account), each payment
 * against it is a payment / receipt voucher, and what is left is the balance. Dues are never
 * deleted; cancelling one reverses its entry.
 */
export const dueDirectionEnum = pgEnum("due_direction", ["pay", "receive"]);
export const dueStatusEnum = pgEnum("due_status", ["open", "part_paid", "settled", "cancelled"]);

export const dues = pgTable(
  "dues",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    direction: dueDirectionEnum("direction").notNull(),
    /** DP-2026-0001 (to pay) / DR-2026-0001 (to receive) */
    docNo: varchar("doc_no", { length: 40 }).notNull(),
    supplierId: integer("supplier_id").references(() => suppliers.id),
    clientId: integer("client_id").references(() => clients.id),
    /** the party's bill / our invoice number */
    billNo: varchar("bill_no", { length: 60 }),
    description: text("description").notNull(),
    billDate: date("bill_date").notNull(),
    dueDate: date("due_date").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    paid: numeric("paid", { precision: 14, scale: 2 }).notNull().default("0"),
    status: dueStatusEnum("status").notNull().default("open"),
    /** what it is for (expense / income account); null = a goods-receipt bill already in the books */
    accountId: integer("account_id").references(() => accounts.id),
    /** the entry that put it in the books */
    voucherId: integer("voucher_id").references(() => vouchers.id),
    /** a customer bill (billing) this due is for: its entry was made by the bill */
    sourceRef: varchar("source_ref", { length: 40 }),
    /** the customer promised to pay on this day: no reminders before it */
    promisedOn: date("promised_on"),
    /** automatic reminders sent for this due, and when the last one went */
    reminderCount: integer("reminder_count").notNull().default(0),
    lastRemindedAt: timestamp("last_reminded_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("dues_org_doc_uq").on(t.orgId, t.docNo),
    index("dues_open_idx").on(t.orgId, t.direction, t.status, t.dueDate),
    check("due_one_party", sql`(${t.direction} = 'pay' and ${t.supplierId} is not null and ${t.clientId} is null) or (${t.direction} = 'receive' and ${t.clientId} is not null and ${t.supplierId} is null)`),
    check("due_amounts", sql`${t.amount} > 0 and ${t.paid} >= 0 and ${t.paid} <= ${t.amount}`),
    check("due_dates", sql`${t.dueDate} >= ${t.billDate}`),
  ],
);

// ---------------- customer advances ----------------
/**
 * Money a customer paid beyond what they owed: kept for them and used up by their next bills
 * (oldest advance first). In the books it is a receipt on the customer's account (Dr cash,
 * Cr customer), so their account shows it in their favour until a bill uses it.
 */
export const customerAdvances = pgTable(
  "customer_advances",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    clientId: integer("client_id")
      .notNull()
      .references(() => clients.id),
    /** ADV-2026-0001 */
    docNo: varchar("doc_no", { length: 40 }).notNull(),
    receivedOn: date("received_on").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    /** how much later bills have used */
    used: numeric("used", { precision: 14, scale: 2 }).notNull().default("0"),
    cashAccountId: integer("cash_account_id")
      .notNull()
      .references(() => accounts.id),
    voucherId: integer("voucher_id")
      .notNull()
      .references(() => vouchers.id),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** undone (typed by mistake, before any bill used it): its receipt is reversed; never deleted */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: text("cancelled_by"),
  },
  (t) => [
    uniqueIndex("advances_org_doc_uq").on(t.orgId, t.docNo),
    index("advances_client_idx").on(t.orgId, t.clientId),
    check("advance_amounts", sql`${t.amount} > 0 and ${t.used} >= 0 and ${t.used} <= ${t.amount}`),
  ],
);

/** Money paid / received against a due (part or full). */
export const duePayments = pgTable(
  "due_payments",
  {
    id: serial("id").primaryKey(),
    dueId: integer("due_id")
      .notNull()
      .references(() => dues.id),
    paidOn: date("paid_on").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    cashAccountId: integer("cash_account_id")
      .notNull()
      .references(() => accounts.id),
    voucherId: integer("voucher_id")
      .notNull()
      .references(() => vouchers.id),
    /** cheque / UPI reference */
    instrumentRef: varchar("instrument_ref", { length: 60 }),
    /** paid out of the customer's advance (its receipt was booked when the advance came in) */
    advanceId: integer("advance_id").references(() => customerAdvances.id),
    /** its bill was cancelled and the money went back to the advance: the row stays in the database
     *  (a record for checking the books), but the app counts and shows it nowhere */
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("due_payments_due_idx").on(t.dueId), check("due_payment_positive", sql`${t.amount} > 0`)],
);

// ---------------- payment promises ----------------
/**
 * Every "I will pay on <day>" a customer gave (told to the owner, typed in the app, or written
 * on WhatsApp). The open bills' promisedOn holds the latest one; this keeps them all, so the
 * customer's reliability can be judged on promises kept and broken.
 */
export const duePromises = pgTable(
  "due_promises",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    clientId: integer("client_id")
      .notNull()
      .references(() => clients.id),
    /** the day they said they would pay */
    promisedOn: date("promised_on").notNull(),
    /** the day they said it */
    madeOn: date("made_on").notNull(),
    /** what they owed on the bills it covers when they said it */
    owedThen: numeric("owed_then", { precision: 14, scale: 2 }).notNull(),
    /** owner (WhatsApp from the owner), customer (WhatsApp from the customer), app */
    source: varchar("source", { length: 12 }).notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("due_promises_client_idx").on(t.orgId, t.clientId, t.promisedOn)],
);
