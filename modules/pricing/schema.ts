import { sql } from "drizzle-orm";
import { check, date, index, integer, numeric, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { items } from "@/modules/catalog/schema";
import { clientGroups } from "@/modules/parties/schema";

// ---------------- price master ----------------
/**
 * Selling-price revisions for finished goods. The price on a date = the revision with the latest
 * effective_from on or before that date (before the first one: the first one, see pick.ts). Revisions already in effect are history (never edited);
 * future ones can be changed or withdrawn until their date.
 * A revision with a customer group is that group's price (an area or kind of buyer); a customer
 * in the group pays it, everyone else the standard price (group null).
 */
export const itemPrices = pgTable(
  "item_prices",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    /** null = the standard price */
    groupId: integer("group_id").references(() => clientGroups.id),
    price: numeric("price", { precision: 12, scale: 2 }).notNull(),
    effectiveFrom: date("effective_from").notNull(),
    /** reason / order reference, e.g. "EO order 12/2026" */
    note: text("note"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [
    // one price per product per day, standard (no group) and per group; two partial indexes rather
    // than NULLS NOT DISTINCT so any Postgres version works
    uniqueIndex("item_prices_std_from_uq").on(t.itemId, t.effectiveFrom).where(sql`${t.groupId} is null`),
    uniqueIndex("item_prices_group_from_uq").on(t.itemId, t.groupId, t.effectiveFrom).where(sql`${t.groupId} is not null`),
    index("item_prices_org_idx").on(t.orgId),
    check("item_prices_nonneg", sql`${t.price} >= 0`),
  ],
);
