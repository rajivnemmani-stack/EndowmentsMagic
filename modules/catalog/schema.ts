import { sql } from "drizzle-orm";
import { boolean, check, integer, numeric, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";

/** One item master, typed: what you make & sell vs what you buy & consume. Add "semi_finished", "consumable"… later. */
export const itemTypeEnum = pgEnum("item_type", ["finished_good", "raw_material", "packing_material"]);

export const units = pgTable(
  "units",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** short code shown in grids: pcs, kg, ltr, box, plate */
    code: varchar("code", { length: 16 }).notNull(),
    name: text("name").notNull(),
    nameLocal: text("name_local"),
    /** pcs → false (whole numbers only); kg → true (up to 2 decimals) */
    allowDecimal: boolean("allow_decimal").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who created it ("system" = seeded) */
    createdBy: text("created_by").notNull().default("system"),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("units_org_code_uq").on(t.orgId, t.code)],
);

export const itemCategories = pgTable(
  "item_categories",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** categories are per item type (Prasadam vs Grains & pulses) */
    itemType: itemTypeEnum("item_type").notNull().default("finished_good"),
    name: text("name").notNull(),
    nameLocal: text("name_local"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who created it ("system" = seeded) */
    createdBy: text("created_by").notNull().default("system"),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("categories_org_type_name_uq").on(t.orgId, t.itemType, t.name)],
);

/** Where stock is kept, and under what conditions (Dry store, Cold room 2–8 °C, Freezer −18 °C). */
export const storageLocations = pgTable(
  "storage_locations",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 16 }).notNull(),
    name: text("name").notNull(),
    nameLocal: text("name_local"),
    /** free text for now ("2–8 °C", "Ambient, dry"); numeric min/max can come with monitoring */
    condition: text("condition"),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who created it ("system" = seeded) */
    createdBy: text("created_by").notNull().default("system"),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("storage_org_code_uq").on(t.orgId, t.code)],
);

export const items = pgTable(
  "items",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    itemType: itemTypeEnum("item_type").notNull().default("finished_good"),
    /** optional SKU / item code (unique across all item types) */
    code: varchar("code", { length: 32 }),
    /** what everything shows: the product and its size, "Rose water 500 ml" */
    name: text("name").notNull(),
    nameLocal: text("name_local"),
    /** the product a size belongs to, "Rose water" (sizes of one product share it); null = the name */
    baseName: text("base_name"),
    /** pack size, 500 with size_unit "ml"; null = one size, nothing to tell apart */
    size: numeric("size", { precision: 10, scale: 3 }),
    sizeUnit: varchar("size_unit", { length: 4 }),
    categoryId: integer("category_id").references(() => itemCategories.id),
    unitId: integer("unit_id")
      .notNull()
      .references(() => units.id),
    active: boolean("active").notNull().default(true),
    /** order on printed forms and pick lists */
    sortOrder: integer("sort_order").notNull().default(0),
    /** days the item stays fit for use/sale from production or receipt; null = not tracked */
    shelfLifeDays: integer("shelf_life_days"),
    /** default storage location */
    storageId: integer("storage_id").references(() => storageLocations.id),
    /** materials: who we usually buy from (groups the purchase plan into orders) */
    preferredSupplierId: integer("preferred_supplier_id"),
    /** materials: usual purchase price per unit (pre-fills purchase orders) */
    purchasePrice: numeric("purchase_price", { precision: 12, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who created it ("system" = seeded) */
    createdBy: text("created_by").notNull().default("system"),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [
    // "Sugar" can exist as a raw material and, say, a packed finished good
    uniqueIndex("items_org_type_name_uq").on(t.orgId, t.itemType, t.name),
    uniqueIndex("items_org_code_uq").on(t.orgId, t.code),
    check("items_size_whole", sql`(${t.size} IS NULL) = (${t.sizeUnit} IS NULL) AND (${t.size} IS NULL OR ${t.size} > 0) AND (${t.sizeUnit} IS NULL OR ${t.sizeUnit} IN ('ml', 'l', 'g', 'kg'))`),
    check("items_shelf_life_range", sql`${t.shelfLifeDays} IS NULL OR (${t.shelfLifeDays} >= 0 AND ${t.shelfLifeDays} <= 3650)`),
  ],
);

export type Unit = typeof units.$inferSelect;

export type StorageLocation = typeof storageLocations.$inferSelect;

export type ItemCategory = typeof itemCategories.$inferSelect;

export type Item = typeof items.$inferSelect;
