import { sql } from "drizzle-orm";
import { boolean, check, index, integer, numeric, pgEnum, pgTable, real, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { items } from "@/modules/catalog/schema";

export const sheetStatusEnum = pgEnum("sheet_status", ["draft", "submitted"]);

export const lineSourceEnum = pgEnum("line_source", ["manual", "form_ocr", "ai_ocr"]);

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

export type ProjectionSheet = typeof projectionSheets.$inferSelect;

export type ProjectionLine = typeof projectionLines.$inferSelect;
