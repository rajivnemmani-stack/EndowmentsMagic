import { sql } from "drizzle-orm";
import { check, date, index, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { items } from "@/modules/catalog/schema";
import { stockLots } from "@/modules/inventory/schema";
import { suppliers } from "@/modules/parties/schema";

export const poStatusEnum = pgEnum("po_status", ["draft", "ordered", "partly_received", "received", "cancelled"]);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** PO-2026-0001: sequential per org and financial year (doc_sequences) */
    poNo: varchar("po_no", { length: 40 }).notNull(),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    status: poStatusEnum("status").notNull().default("draft"),
    orderDate: date("order_date").notNull(),
    expectedDate: date("expected_date"),
    notes: text("notes"),
    createdBy: text("created_by").notNull(),
    orderedBy: text("ordered_by"),
    orderedAt: timestamp("ordered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("po_org_no_uq").on(t.orgId, t.poNo), index("po_org_status_idx").on(t.orgId, t.status)],
);

export const poLines = pgTable(
  "po_lines",
  {
    id: serial("id").primaryKey(),
    poId: integer("po_id")
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
    rate: numeric("rate", { precision: 12, scale: 2 }),
    /** running total of goods receipts against this line */
    receivedQty: numeric("received_qty", { precision: 14, scale: 3 }).notNull().default("0"),
    position: integer("position").notNull().default(0),
  },
  (t) => [uniqueIndex("po_lines_po_item_uq").on(t.poId, t.itemId), check("po_lines_qty_pos", sql`${t.qty} > 0`)],
);

/** Where received material came from: bought from a vendor, or given by a donor (temples). */
export const receiptSourceEnum = pgEnum("receipt_source", ["vendor", "donor"]);

/**
 * Material receipt note (MRN): what actually arrived. Creates stock lots + receipt moves (doc_no = grn_no).
 * Vendor receipts may be against a purchase order or direct; donor receipts record the donor and an
 * optional estimated value (for acknowledgements / 80G), never a price owed.
 */
export const goodsReceipts = pgTable(
  "goods_receipts",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    grnNo: varchar("grn_no", { length: 40 }).notNull(),
    poId: integer("po_id").references(() => purchaseOrders.id),
    source: receiptSourceEnum("source").notNull().default("vendor"),
    supplierId: integer("supplier_id").references(() => suppliers.id),
    donorName: text("donor_name"),
    donorPhone: varchar("donor_phone", { length: 20 }),
    donorAddress: text("donor_address"),
    /** optional, for 80G donation receipts */
    donorPan: varchar("donor_pan", { length: 10 }),
    receivedOn: date("received_on").notNull(),
    /** supplier's bill / invoice number */
    invoiceNo: varchar("invoice_no", { length: 60 }),
    notes: text("notes"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("grn_org_no_uq").on(t.orgId, t.grnNo),
    index("grn_po_idx").on(t.poId),
    index("grn_donor_phone_idx").on(t.orgId, t.donorPhone),
    check("grn_source_party", sql`(${t.source} = 'vendor' AND ${t.supplierId} IS NOT NULL) OR (${t.source} = 'donor' AND ${t.donorName} IS NOT NULL AND ${t.poId} IS NULL)`),
  ],
);

export const grnLines = pgTable("grn_lines", {
  id: serial("id").primaryKey(),
  grnId: integer("grn_id")
    .notNull()
    .references(() => goodsReceipts.id, { onDelete: "cascade" }),
  poLineId: integer("po_line_id").references(() => poLines.id),
  itemId: integer("item_id")
    .notNull()
    .references(() => items.id),
  qty: numeric("qty", { precision: 14, scale: 3 }).notNull(),
  rate: numeric("rate", { precision: 12, scale: 2 }),
  lotId: integer("lot_id")
    .notNull()
    .references(() => stockLots.id),
});
