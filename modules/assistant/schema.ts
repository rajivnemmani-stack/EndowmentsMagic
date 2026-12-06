import { index, integer, jsonb, pgEnum, pgTable, serial, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { users } from "@/modules/identity/schema";

/**
 * What the WhatsApp assistant understood and is waiting for a YES on. Nothing reaches stock,
 * bills or the books until the person confirms; a draft not confirmed in 24 hours expires.
 */
export const draftStatusEnum = pgEnum("draft_status", ["pending", "confirmed", "cancelled", "expired", "failed"]);

export const assistantDrafts = pgTable(
  "assistant_drafts",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** the person who asked (owner / staff), acting with their own permissions */
    userId: integer("user_id").references(() => users.id),
    /** who to answer */
    phone: varchar("phone", { length: 20 }).notNull(),
    /** bill, payment, reseller_sale, promise, new_customer… */
    kind: varchar("kind", { length: 24 }).notNull(),
    payload: jsonb("payload").notNull(),
    /** what was shown to the person before they said YES */
    summary: text("summary").notNull(),
    status: draftStatusEnum("status").notNull().default("pending"),
    /** what confirming made (INV-2026-0004…) or why it failed */
    result: text("result"),
    /** the incoming message it came from */
    inboxId: integer("inbox_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [index("assistant_drafts_phone_idx").on(t.phone, t.status, t.createdAt)],
);
