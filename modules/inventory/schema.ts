import { sql } from "drizzle-orm";
import { check, date, index, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { storageLocations, items } from "@/modules/catalog/schema";
import { boms } from "@/modules/bom/schema";

// ---------------- inventory ----------------
/**
 * Lot-based, ledger-driven stock.
 *  - stock_lots: one row per batch received or produced; carries its own expiry date.
 *  - stock_moves: append-only ledger (+ in, − out). On-hand = SUM(qty) per lot. Nothing is ever
 *    edited or deleted; mistakes are fixed with an adjustment, so history and audits always add up.
 * Expired = lot with stock left and expiry_date before today. Writing it off is a move too.
 */
export const moveTypeEnum = pgEnum("move_type", [
  "receipt", // raw/packing received (purchase/GRN later links here)
  "production", // finished good made
  "consumption", // material used by a production (via BOM)
  "issue", // finished good sold/distributed, or material issued for other use
  "adjustment", // stock count correction (+/−)
  "expiry_writeoff", // expired stock disposed
]);

export const stockLots = pgTable(
  "stock_lots",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    storageId: integer("storage_id").references(() => storageLocations.id),
    /** human lot / batch number, unique per item */
    lotNo: varchar("lot_no", { length: 40 }).notNull(),
    /** received or produced on */
    receivedOn: date("received_on").notNull(),
    /** null = never expires (no shelf life tracked) */
    expiryDate: date("expiry_date"),
    /** cost of one unit of this batch (purchase rate / donated value); null = not valued */
    unitCost: numeric("unit_cost", { precision: 14, scale: 4 }),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lots_item_lot_uq").on(t.itemId, t.lotNo),
    index("lots_org_item_idx").on(t.orgId, t.itemId),
    index("lots_expiry_idx").on(t.orgId, t.expiryDate),
  ],
);

export const stockMoves = pgTable(
  "stock_moves",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    lotId: integer("lot_id")
      .notNull()
      .references(() => stockLots.id),
    /** denormalised from the lot for fast per-item reports */
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    type: moveTypeEnum("type").notNull(),
    /** business date the movement happened (reports group by this, not by created_at) */
    moveDate: date("move_date").notNull(),
    /** signed: + into stock, − out of stock; in the item's unit */
    qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
    /** groups the moves of one action (a production run = 1 production + n consumptions) */
    docNo: varchar("doc_no", { length: 40 }).notNull(),
    /** for production: the BOM version used */
    bomId: integer("bom_id").references(() => boms.id),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("moves_lot_idx").on(t.lotId),
    index("moves_org_item_idx").on(t.orgId, t.itemId),
    index("moves_doc_idx").on(t.orgId, t.docNo),
    index("moves_org_date_idx").on(t.orgId, t.moveDate),
    check("moves_qty_nonzero", sql`${t.qty} <> 0`),
  ],
);

export type StockLot = typeof stockLots.$inferSelect;

export type StockMove = typeof stockMoves.$inferSelect;
