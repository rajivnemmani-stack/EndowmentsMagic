import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Core of a configurable ERP. Everything hangs off an organization (tenant); the business type
 * (temple, retail, restaurant, …) only picks defaults and wording — no module is temple-specific.
 *
 * Masters:   organizations → units, item_categories, items
 * Modules:   projection_sheets → projection_lines   (first module: monthly sales projections)
 * Next:      actuals, rates/price lists, approvals, forecasts — new tables keyed on (org, item, period).
 */

export const orgTypeEnum = pgEnum("org_type", ["temple", "retail", "restaurant", "manufacturing", "other"]);
export const sheetStatusEnum = pgEnum("sheet_status", ["draft", "submitted"]);
export const lineSourceEnum = pgEnum("line_source", ["manual", "form_ocr", "ai_ocr"]);
/** One item master, typed: what you make & sell vs what you buy & consume. Add "semi_finished", "consumable"… later. */
export const itemTypeEnum = pgEnum("item_type", ["finished_good", "raw_material", "packing_material"]);
export const bomStatusEnum = pgEnum("bom_status", ["draft", "active", "archived"]);

/** Wording overrides per organization, e.g. { appTitle: { en: "Prasadam Projections", te: "ప్రసాదం అంచనాలు" } } */
export type OrgLabels = Partial<Record<"appTitle" | "item" | "items", Partial<Record<string, string>>>>;

export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  /** name in the local language (shown alongside, printed on forms) */
  nameLocal: text("name_local"),
  orgType: orgTypeEnum("org_type").notNull().default("other"),
  /** ISO code of the second language used for names and UI ("te", "hi", "ta"…); null = English only */
  localLanguage: varchar("local_language", { length: 8 }),
  logoUrl: text("logo_url"),
  bannerUrl: text("banner_url"),
  brandColor: varchar("brand_color", { length: 9 }),
  labels: jsonb("labels").$type<OrgLabels>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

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
    name: text("name").notNull(),
    nameLocal: text("name_local"),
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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // "Sugar" can exist as a raw material and, say, a packed finished good
    uniqueIndex("items_org_type_name_uq").on(t.orgId, t.itemType, t.name),
    uniqueIndex("items_org_code_uq").on(t.orgId, t.code),
    check("items_shelf_life_range", sql`${t.shelfLifeDays} IS NULL OR (${t.shelfLifeDays} >= 0 AND ${t.shelfLifeDays} <= 3650)`),
  ],
);

export const projectionSheets = pgTable(
  "projection_sheets",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** YYYY-MM */
    period: varchar("period", { length: 7 }).notNull(),
    status: sheetStatusEnum("status").notNull().default("draft"),
    sourceImagePath: text("source_image_path"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /** username who locked the sheet */
    submittedBy: text("submitted_by"),
  },
  (t) => [
    uniqueIndex("sheets_org_period_uq").on(t.orgId, t.period),
    check("sheets_period_fmt", sql`${t.period} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

export const projectionLines = pgTable(
  "projection_lines",
  {
    id: serial("id").primaryKey(),
    sheetId: integer("sheet_id")
      .notNull()
      .references(() => projectionSheets.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id),
    qty: numeric("qty", { precision: 7, scale: 2 }).notNull(),
    source: lineSourceEnum("source").notNull().default("manual"),
    /** OCR confidence 0..1 (null for manual entry) */
    confidence: real("confidence"),
    needsReview: boolean("needs_review").notNull().default(false),
    /** display order within the sheet (0 = top) */
    position: integer("position").notNull().default(0),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lines_sheet_item_uq").on(t.sheetId, t.itemId),
    index("lines_sheet_idx").on(t.sheetId),
    check("lines_qty_range", sql`${t.qty} > 0 AND ${t.qty} <= 10000`),
  ],
);

// ---------------- users & access ----------------
/**
 * Identity today = username (unique per organization, case-insensitive) + password, optional mobile.
 * Email / OTP / SSO can be added later as extra columns or a `user_identities` table without
 * touching roles, sessions or any module.
 */

export const roles = pgTable(
  "roles",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** stable key used in code/seeds: admin, eo, clerk, viewer, or custom-… */
    code: varchar("code", { length: 32 }).notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** permission codes, see lib/permissions.ts */
    permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
    /** built-in roles can't be deleted; the admin role's permissions can't be reduced */
    isSystem: boolean("is_system").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("roles_org_code_uq").on(t.orgId, t.code), uniqueIndex("roles_org_name_uq").on(t.orgId, t.name)],
);

export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** login name, stored lowercase */
    username: varchar("username", { length: 32 }).notNull(),
    displayName: text("display_name").notNull(),
    /** optional; unique per org when present (future: OTP login) */
    phone: varchar("phone", { length: 15 }),
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id),
    /** scrypt$N$r$p$salt$hash */
    passwordHash: text("password_hash").notNull(),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    active: boolean("active").notNull().default(true),
    failedLogins: integer("failed_logins").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_org_username_uq").on(t.orgId, t.username),
    uniqueIndex("users_org_phone_uq").on(t.orgId, t.phone),
    check("users_username_fmt", sql`${t.username} ~ '^[a-z0-9._-]{3,32}$'`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** sha256 of the cookie token — a DB leak doesn't leak live sessions */
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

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
export type Bom = typeof boms.$inferSelect;
export type BomLine = typeof bomLines.$inferSelect;
export type Role = typeof roles.$inferSelect;
export type User = typeof users.$inferSelect;
export type Organization = typeof organizations.$inferSelect;
export type Unit = typeof units.$inferSelect;
export type StorageLocation = typeof storageLocations.$inferSelect;
export type ItemCategory = typeof itemCategories.$inferSelect;
export type Item = typeof items.$inferSelect;
export type ProjectionSheet = typeof projectionSheets.$inferSelect;
export type ProjectionLine = typeof projectionLines.$inferSelect;
