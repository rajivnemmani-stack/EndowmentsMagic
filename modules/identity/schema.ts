import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { organizations } from "@/modules/platform/schema";

// ---------------- users & access ----------------
/**
 * Identity = username or email (both unique, case-insensitive) + password, optional mobile.
 * Reset and invitation links are one-time tokens (auth_tokens). OTP / SSO can be added later
 * without touching roles, sessions or any module.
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
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** audit: username who created it ("system" = seeded) */
    createdBy: text("created_by").notNull().default("system"),
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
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
    /** optional; unique when present (WhatsApp: messages from this number act as this person) */
    phone: varchar("phone", { length: 15 }),
    /** optional; unique when present, stored lowercase (sign-in, password reset, invitations) */
    email: varchar("email", { length: 254 }),
    /** runs the platform: creates businesses and switches their modules on or off */
    isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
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
    /** audit: username who last changed it */
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [
    // one login per person across all entities
    uniqueIndex("users_username_uq").on(t.username),
    uniqueIndex("users_phone_uq").on(t.phone),
    uniqueIndex("users_email_uq").on(t.email),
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

/** One-time links sent by email: reset a forgotten password, or accept an invitation. */
export const authTokens = pgTable(
  "auth_tokens",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 16 }).notNull(),
    /** sha256 of the token in the link */
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("auth_tokens_hash_uq").on(t.tokenHash), index("auth_tokens_user_idx").on(t.userId)],
);

// ---------------- multi-entity access ----------------
/**
 * Which entities (organizations: temples, units…) a user may work in, and with which role there.
 * Users are global (one login); every business table stays keyed by org_id, so entities never mix.
 * users.org_id = the entity the account was created in; users.role_id mirrors the role there.
 */
export const userAccess = pgTable(
  "user_access",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    orgId: integer("org_id")
      .notNull()
      .references(() => organizations.id),
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id),
    /** removing someone from one entity doesn't touch their access elsewhere */
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by").notNull().default("system"),
    updatedBy: text("updated_by").notNull().default("system"),
  },
  (t) => [uniqueIndex("user_access_user_org_uq").on(t.userId, t.orgId), index("user_access_org_idx").on(t.orgId)],
);

export type Role = typeof roles.$inferSelect;

export type User = typeof users.$inferSelect;
