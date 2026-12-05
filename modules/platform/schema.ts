import type { OrgLabels } from "./types";
import { index, integer, jsonb, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

/**
 * Core of a configurable ERP. Everything hangs off an organization (tenant); the business type
 * (temple, retail, restaurant, …) only picks defaults and wording — no module is temple-specific.
 *
 * Masters:   organizations → units, item_categories, items
 * Modules:   projection_sheets → projection_lines   (first module: monthly sales projections)
 * Next:      actuals, rates/price lists, approvals, forecasts — new tables keyed on (org, item, period).
 */
export const orgTypeEnum = pgEnum("org_type", ["temple", "retail", "restaurant", "manufacturing", "other"]);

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
  /** audit: username who created it ("system" = seeded) */
  createdBy: text("created_by").notNull().default("system"),
  /** audit: username who last changed it */
  updatedBy: text("updated_by").notNull().default("system"),
});

// ---------------- reliability ----------------
/**
 * Idempotency keys: the browser gives every user action a unique key and re-sends it after a power
 * cut / network drop. The first request stores its result here (in the same transaction as the
 * change, for stock movements); repeats get the stored result instead of doing the work twice.
 * Safe to purge rows older than ~30 days.
 */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    key: varchar("key", { length: 64 }).notNull(),
    userId: integer("user_id").notNull(),
    /** which action the key was used for (a key reused for another action is refused) */
    action: varchar("action", { length: 64 }).notNull(),
    response: jsonb("response"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("idem_org_key_uq").on(t.orgId, t.key), index("idem_created_idx").on(t.createdAt)],
);

/** Human-friendly running numbers (PO-2026-0001, GRN-2026-0001) per org, prefix and financial year. */
export const docSequences = pgTable(
  "doc_sequences",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    prefix: varchar("prefix", { length: 10 }).notNull(),
    fy: integer("fy").notNull(),
    last: integer("last").notNull().default(0),
  },
  (t) => [uniqueIndex("doc_seq_uq").on(t.orgId, t.prefix, t.fy)],
);

export type Organization = typeof organizations.$inferSelect;
