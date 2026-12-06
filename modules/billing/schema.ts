import { sql } from "drizzle-orm";
import { check, date, index, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { items } from "@/modules/catalog/schema";
import { clients } from "@/modules/parties/schema";

/**
 * Customer bills: goods sold to a customer, usually on credit. Posting a bill takes the stock out,
 * puts the sale in the books (customer owes, sales up, cost of goods sold) and opens a due in
 * payments. Bills are never edited after posting; cancelling puts everything back.
 */
export const billStatusEnum = pgEnum("bill_status", ["posted", "cancelled"]);

export const bills = pgTable(
  "bills",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** INV-2026-0001 */
    docNo: varchar("doc_no", { length: 40 }).notNull(),
    clientId: integer("client_id")
      .notNull()
      .references(() => clients.id),
    billDate: date("bill_date").notNull(),
    dueDate: date("due_date").notNull(),
    total: numeric("total", { precision: 14, scale: 2 }).notNull(),
    status: billStatusEnum("status").notNull().default("posted"),
    notes: text("notes"),
    /** app = typed on a screen; whatsapp = confirmed from a WhatsApp message */
    source: varchar("source", { length: 16 }).notNull().default("app"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledBy: text("cancelled_by"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
  },
  (t) => [uniqueIndex("bills_org_doc_uq").on(t.orgId, t.docNo), index("bills_client_idx").on(t.orgId, t.clientId, t.billDate), check("bill_dates", sql`${t.dueDate} >= ${t.billDate}`)],
);

export const billLines = pgTable(
  "bill_lines",
  {
    id: serial("id").primaryKey(),
    billId: integer("bill_id")
      .notNull()
      .references(() => bills.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
    /** the rate charged (the customer's group price unless changed) */
    rate: numeric("rate", { precision: 12, scale: 2 }).notNull(),
    /** the price list rate at the time, to see discounts */
    listRate: numeric("list_rate", { precision: 12, scale: 2 }),
  },
  (t) => [index("bill_lines_bill_idx").on(t.billId), check("bill_line_qty", sql`${t.qty} > 0`), check("bill_line_rate", sql`${t.rate} >= 0`)],
);

/**
 * What a reseller (a customer who sells our goods on) reports selling to their own buyers: who,
 * where, what and at what price. For insight only: it does not touch our stock or books (the
 * reseller already bought those goods from us on a bill).
 */
export const resellerSales = pgTable(
  "reseller_sales",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    resellerId: integer("reseller_id")
      .notNull()
      .references(() => clients.id),
    soldOn: date("sold_on").notNull(),
    buyerName: text("buyer_name").notNull(),
    place: text("place"),
    /** our product when it matched, else the words used */
    itemId: integer("item_id").references(() => items.id),
    itemText: text("item_text"),
    qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
    rate: numeric("rate", { precision: 12, scale: 2 }),
    source: varchar("source", { length: 16 }).notNull().default("app"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("reseller_sales_idx").on(t.orgId, t.resellerId, t.soldOn), check("reseller_sale_qty", sql`${t.qty} > 0`)],
);
