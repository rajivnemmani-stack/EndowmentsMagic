import { index, integer, jsonb, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";

/**
 * Messages in and out (WhatsApp, email). Everything sent goes through the outbox first, so a
 * message is never lost when a provider is down, every send is visible to the business, and the
 * same reminder is never sent twice (dedupe key). Incoming messages are stored before anything
 * acts on them, once per provider message id.
 */
export const channelEnum = pgEnum("message_channel", ["whatsapp", "email"]);
export const outboxStatusEnum = pgEnum("outbox_status", ["queued", "sent", "delivered", "read", "failed", "skipped"]);

export const outbox = pgTable(
  "outbox",
  {
    id: serial("id").primaryKey(),
    /** null = platform mail (password reset before sign-in) */
    orgId: integer("org_id").references(() => organizations.id),
    channel: channelEnum("channel").notNull(),
    /** phone in international form (WhatsApp) or email address */
    toAddress: varchar("to_address", { length: 254 }).notNull(),
    /** shown in the business's message list: who it is (customer name…) */
    toName: text("to_name"),
    subject: text("subject"),
    /** the text as the person reads it */
    body: text("body").notNull(),
    /** WhatsApp template (needed outside the 24-hour reply window) and its parameters */
    template: varchar("template", { length: 80 }),
    templateParams: jsonb("template_params").$type<string[]>(),
    /** what it is about: "reminder:client:12", "bill:INV-2026-0003", "auth:reset" */
    ref: varchar("ref", { length: 80 }),
    /** the same key is sent at most once (e.g. one reminder per customer per day) */
    dedupeKey: varchar("dedupe_key", { length: 120 }),
    status: outboxStatusEnum("status").notNull().default("queued"),
    /** whatsapp-cloud, resend, log (development: recorded, not sent) */
    provider: varchar("provider", { length: 24 }),
    providerMessageId: varchar("provider_message_id", { length: 120 }),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    createdBy: text("created_by").notNull().default("system"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outbox_status_idx").on(t.status, t.createdAt),
    index("outbox_org_idx").on(t.orgId, t.createdAt),
    uniqueIndex("outbox_dedupe_uq").on(t.dedupeKey),
    index("outbox_provider_msg_idx").on(t.providerMessageId),
  ],
);

export const inbox = pgTable(
  "inbox",
  {
    id: serial("id").primaryKey(),
    /** the entity the sender belongs to (null until matched) */
    orgId: integer("org_id").references(() => organizations.id),
    channel: channelEnum("channel").notNull(),
    fromAddress: varchar("from_address", { length: 254 }).notNull(),
    fromName: text("from_name"),
    body: text("body").notNull(),
    /** the provider's id: a webhook delivered twice is stored once */
    providerMessageId: varchar("provider_message_id", { length: 120 }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    /** what the system did with it ("draft bill INV…", "promise noted", "ignored: auto-reply") */
    outcome: text("outcome"),
    raw: jsonb("raw"),
  },
  (t) => [uniqueIndex("inbox_provider_msg_uq").on(t.providerMessageId), index("inbox_org_idx").on(t.orgId, t.receivedAt), index("inbox_from_idx").on(t.fromAddress, t.receivedAt)],
);
