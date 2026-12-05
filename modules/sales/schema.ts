import { sql } from "drizzle-orm";
import { check, date, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { items } from "@/modules/catalog/schema";

// ---------------- daily sales ----------------
/**
 * One tally sheet per day: how much of each product went out at the counter. While "open" it's a
 * draft (autosaved, full-replace). "Closing the day" takes the quantities out of stock (FEFO) as
 * issue moves with doc_no = the sheet's doc number; reopening reverses exactly those moves.
 */
export const salesDayStatusEnum = pgEnum("sales_day_status", ["open", "closed"]);

export const salesDays = pgTable(
  "sales_days",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    saleDate: date("sale_date").notNull(),
    status: salesDayStatusEnum("status").notNull().default("open"),
    /** e.g. SAL-20261203; also the doc_no of its stock moves */
    docNo: varchar("doc_no", { length: 40 }).notNull(),
    notes: text("notes"),
    /** times reopened (reversal docs are suffixed -R1, -R2 …) */
    reopenCount: integer("reopen_count").notNull().default(0),
    /** photo of the paper sales sheet it was read from (kept for audit) */
    sourceImagePath: text("source_image_path"),
    createdBy: text("created_by").notNull(),
    updatedBy: text("updated_by").notNull(),
    closedBy: text("closed_by"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sales_days_org_date_uq").on(t.orgId, t.saleDate)],
);

export const salesLines = pgTable(
  "sales_lines",
  {
    id: serial("id").primaryKey(),
    salesDayId: integer("sales_day_id")
      .notNull()
      .references(() => salesDays.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
    /** price per unit at the time of sale (copied, so later price changes don't rewrite history) */
    rate: numeric("rate", { precision: 12, scale: 2 }),
  },
  (t) => [uniqueIndex("sales_lines_day_item_uq").on(t.salesDayId, t.itemId), check("sales_lines_qty_pos", sql`${t.qty} > 0`)],
);
