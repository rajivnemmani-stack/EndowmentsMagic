import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgEnum, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";
import { users } from "@/modules/identity/schema";
import type { SnapshotRows } from "./types";

// ---------------- change requests (maker → checker) ----------------
/**
 * Every master change and every change to a submitted transaction is a request. A maker's request
 * waits for the final authority (Executive Officer); the authority's own changes are recorded as
 * approved at once. Requests are never deleted: together with `approval_events` they are the audit
 * trail ("who asked, who approved, what changed, why").
 */
export const approvalStatusEnum = pgEnum("approval_status", ["pending", "applying", "approved", "rejected", "withdrawn", "failed"]);
export const approvalOperationEnum = pgEnum("approval_operation", ["create", "update", "delete", "reopen", "reverse", "unlock", "other"]);

export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: serial("id").primaryKey(),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    /** action code, e.g. "catalog.item.update" (see app/api/_approvals.ts) */
    action: varchar("action", { length: 60 }).notNull(),
    operation: approvalOperationEnum("operation").notNull(),
    /** which record it changes ("item:12"); null for new records. One pending request per record. */
    ref: varchar("ref", { length: 80 }),
    /** what it is, in words: "Change item Laddu" */
    title: text("title").notNull(),
    /** the maker's justification */
    reason: text("reason"),
    /** the validated input, replayed on approval */
    payload: jsonb("payload").notNull(),
    /** the record as it was when asked (also detects changes made in between) */
    before: jsonb("before").$type<SnapshotRows>(),
    /** the record as it will be */
    after: jsonb("after").$type<SnapshotRows>(),
    status: approvalStatusEnum("status").notNull().default("pending"),
    requestedBy: integer("requested_by")
      .notNull()
      .references(() => users.id),
    requestedByName: text("requested_by_name").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    decidedBy: integer("decided_by").references(() => users.id),
    decidedByName: text("decided_by_name"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    /** why applying failed (the change was refused by its own rules at approval time) */
    error: text("error"),
    /** when the maker saw the decision (drives their notification) */
    requesterSeenAt: timestamp("requester_seen_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("approval_one_open_per_record").on(t.orgId, t.ref).where(sql`${t.status} in ('pending', 'applying') and ${t.ref} is not null`),
    index("approval_by_status").on(t.orgId, t.status),
    index("approval_by_requester").on(t.requestedBy, t.status),
  ],
);

/** The approval flow of a request, step by step. */
export const approvalStepEnum = pgEnum("approval_step", ["submitted", "approved", "rejected", "withdrawn", "failed"]);

export const approvalEvents = pgTable(
  "approval_events",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => approvalRequests.id),
    step: approvalStepEnum("step").notNull(),
    byUser: integer("by_user")
      .notNull()
      .references(() => users.id),
    byName: text("by_name").notNull(),
    /** the role they acted in (as it was then) */
    byRole: text("by_role").notNull(),
    note: text("note"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("approval_events_by_request").on(t.requestId)],
);
