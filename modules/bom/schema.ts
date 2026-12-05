import { sql } from "drizzle-orm";
import { check, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { items } from "@/modules/catalog/schema";

export const bomStatusEnum = pgEnum("bom_status", ["draft", "active", "archived"]);

// ---------------- bill of materials ----------------
/**
 * Recipe of a finished good, per batch: "100 pcs Laddu need 3.5 kg besan, 7 kg sugar … 100 covers".
 * Versioned: exactly one active version per product; active/archived versions are read-only, so
 * future production / costing records can point at the exact recipe used.
 * Components are raw or packing materials (single level today; sub-assemblies later = semi_finished
 * components + a cycle check).
 */
export const boms = pgTable(
  "boms",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** the finished good this recipe makes */
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    version: integer("version").notNull(),
    status: bomStatusEnum("status").notNull().default("draft"),
    /** batch size in the product's own unit (100 → per-unit consumption = qty / 100) */
    outputQty: numeric("output_qty", { precision: 12, scale: 3 }).notNull().default("1"),
    notes: text("notes"),
    createdBy: text("created_by").notNull(),
    activatedBy: text("activated_by"),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [
    uniqueIndex("boms_item_version_uq").on(t.itemId, t.version),
    // at most one active and one draft version per product
    uniqueIndex("boms_one_active_uq").on(t.itemId).where(sql`${t.status} = 'active'`),
    uniqueIndex("boms_one_draft_uq").on(t.itemId).where(sql`${t.status} = 'draft'`),
    check("boms_output_pos", sql`${t.outputQty} > 0`),
  ],
);

export const bomLines = pgTable(
  "bom_lines",
  {
    id: serial("id").primaryKey(),
    bomId: integer("bom_id")
      .notNull()
      .references(() => boms.id, { onDelete: "cascade" }),
    /** raw or packing material; quantity is in that item's unit */
    componentId: integer("component_id")
      .notNull()
      .references(() => items.id),
    qty: numeric("qty", { precision: 14, scale: 4 }).notNull(),
    /** expected loss in %, added on top of qty (spillage, breakage, trimming) */
    wastagePct: numeric("wastage_pct", { precision: 5, scale: 2 }).notNull().default("0"),
    position: integer("position").notNull().default(0),
    notes: text("notes"),
  },
  (t) => [
    uniqueIndex("bom_lines_component_uq").on(t.bomId, t.componentId),
    check("bom_lines_qty_pos", sql`${t.qty} > 0`),
    check("bom_lines_wastage_range", sql`${t.wastagePct} >= 0 AND ${t.wastagePct} < 100`),
  ],
);

export type Bom = typeof boms.$inferSelect;

export type BomLine = typeof bomLines.$inferSelect;
