import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, getDb } from "@/modules/platform";
import { organizations } from "@/modules/platform/schema";
import { roles, sessions, userAccess, users } from "./schema";
import type { Actor } from "./auth";
import { hashPassword, passwordProblem } from "./password";
import { ADMIN_PERMISSIONS, isPermission } from "./permissions";
import type { RoleDTO, UserDTO } from "./types";

/**
 * Users, roles and per-entity access.
 *
 *  - A user is one person with one login (username is unique everywhere).
 *  - user_access says which entities they may work in and with which role there; the screen
 *    always manages access for the *active* entity, so admins of one temple never touch another.
 *  - Users are never hard-deleted (their name is on past records). Removing someone from an
 *    entity deactivates their access there; if they have no active access left they are signed out.
 *  - Guard rails: you can't lock yourself out, and every entity keeps at least one active user
 *    who can manage users.
 */

const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,32}$/, "3–32 characters: letters, digits, dot, dash, underscore");
const phone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => v === "" || /^\+?[0-9]{10,15}$/.test(v), "10–15 digits")
  .nullish()
  .transform((v) => v || null);
/** optional; stored lowercase (sign-in, password reset, invitations) */
export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email address")
  .nullish()
  .transform((v) => v || null);

export const UserCreate = z.object({
  username,
  displayName: z.string().trim().min(1).max(80),
  phone,
  email: emailField,
  roleId: z.number().int().positive(),
  password: z.string(),
  /** ask them to choose their own password on first sign-in */
  mustChangePassword: z.boolean().default(true),
});
export const UserUpdate = z.object({
  displayName: z.string().trim().min(1).max(80),
  phone,
  /** left out = unchanged */
  email: emailField.optional(),
  /** role in the active entity */
  roleId: z.number().int().positive(),
  /** access to the active entity */
  active: z.boolean(),
});
/** Give an existing person (e.g. an EO of another temple) access to the active entity. */
export const GrantAccess = z.object({ username, roleId: z.number().int().positive() });
export const PasswordReset = z.object({ password: z.string(), mustChangePassword: z.boolean().default(true) });
export const RoleInput = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).nullish().transform((v) => v || null),
  permissions: z.array(z.string()).transform((p) => [...new Set(p.filter(isPermission))]),
});

export function conflict(e: unknown): never {
  const msg = String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message ?? e);
  if (/users_username_uq/.test(msg)) throw new ApiError(409, "duplicate", "That username is taken. If it's the same person, use “Add existing user” instead.");
  if (/users_phone_uq/.test(msg)) throw new ApiError(409, "duplicate", "Another user already has this mobile number");
  if (/users_email_uq/.test(msg)) throw new ApiError(409, "duplicate", "Another user already has this email address");
  if (/roles_org_name_uq|roles_org_code_uq/.test(msg)) throw new ApiError(409, "duplicate", "A role with this name already exists");
  throw e;
}

async function roleIn(orgId: number, roleId: number) {
  const db = await getDb();
  const [r] = await db.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.orgId, orgId)));
  if (!r) throw new ApiError(422, "bad_role", "Pick a role");
  return r;
}

/** Active users in the entity (optionally excluding one) whose role there can manage users. */
async function managersLeft(orgId: number, excludeUserId?: number, excludeRoleId?: number): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(userAccess)
    .innerJoin(users, eq(users.id, userAccess.userId))
    .innerJoin(roles, eq(roles.id, userAccess.roleId))
    .where(
      and(
        eq(userAccess.orgId, orgId),
        eq(userAccess.active, true),
        eq(users.active, true),
        sql`${roles.permissions} ? 'users.manage'`,
        excludeUserId ? ne(users.id, excludeUserId) : undefined,
        excludeRoleId ? ne(roles.id, excludeRoleId) : undefined,
      ),
    );
  return Number(row.n);
}

/** Sign out someone who no longer has any active access anywhere. */
async function signOutIfNoAccess(userId: number) {
  const db = await getDb();
  const [left] = await db.select({ n: sql<number>`count(*)` }).from(userAccess).where(and(eq(userAccess.userId, userId), eq(userAccess.active, true)));
  if (Number(left.n) === 0) await db.delete(sessions).where(eq(sessions.userId, userId));
}

// ---------------- users ----------------

export async function listUsers(a: Actor): Promise<UserDTO[]> {
  const db = await getDb();
  const rows = await db
    .select({ u: users, acc: userAccess })
    .from(userAccess)
    .innerJoin(users, eq(users.id, userAccess.userId))
    .where(eq(userAccess.orgId, a.orgId))
    .orderBy(asc(users.id));
  // access elsewhere — only for entities the viewer also manages (no peeking at other temples)
  const managed = a.entities.filter((e) => e.id !== a.orgId && e.permissions.includes("users.manage")).map((e) => e.id);
  const others = managed.length && rows.length
    ? await db
        .select({ userId: userAccess.userId, orgId: userAccess.orgId, orgName: organizations.name, role: roles.name, active: userAccess.active })
        .from(userAccess)
        .innerJoin(organizations, eq(organizations.id, userAccess.orgId))
        .innerJoin(roles, eq(roles.id, userAccess.roleId))
        .where(and(inArray(userAccess.orgId, managed), inArray(userAccess.userId, rows.map((r) => r.u.id))))
    : [];
  return rows.map(({ u, acc }) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    phone: u.phone,
    email: u.email,
    roleId: acc.roleId,
    active: acc.active && u.active,
    mustChangePassword: u.mustChangePassword,
    locked: !!u.lockedUntil && u.lockedUntil > new Date(),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
    createdBy: u.createdBy,
    // the later of the person's and their access record's last change
    ...(acc.updatedAt > u.updatedAt ? { updatedBy: acc.updatedBy, updatedAt: acc.updatedAt.toISOString() } : { updatedBy: u.updatedBy, updatedAt: u.updatedAt.toISOString() }),
    otherAccess: others.filter((o) => o.userId === u.id).map(({ orgId, orgName, role, active }) => ({ orgId, orgName, role, active })),
  }));
}

const one = async (a: Actor, id: number) => (await listUsers(a)).find((u) => u.id === id)!;

export async function createUser(a: Actor, input: z.infer<typeof UserCreate>): Promise<UserDTO> {
  const problem = passwordProblem(input.password);
  if (problem) throw new ApiError(400, "weak_password", problem);
  await roleIn(a.orgId, input.roleId);
  const db = await getDb();
  const hash = await hashPassword(input.password);
  try {
    const id = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          orgId: a.orgId,
          username: input.username,
          displayName: input.displayName,
          phone: input.phone,
          email: input.email,
          roleId: input.roleId,
          passwordHash: hash,
          mustChangePassword: input.mustChangePassword,
          createdBy: a.username,
          updatedBy: a.username,
        })
        .returning();
      await tx.insert(userAccess).values({ userId: u.id, orgId: a.orgId, roleId: input.roleId, createdBy: a.username, updatedBy: a.username });
      return u.id;
    });
    return one(a, id);
  } catch (e) {
    conflict(e);
  }
}

/** Add an existing person to the active entity (or re-activate them here). */
export async function grantAccess(a: Actor, input: z.infer<typeof GrantAccess>): Promise<UserDTO> {
  await roleIn(a.orgId, input.roleId);
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.username, input.username));
  if (!u || !u.active) throw new ApiError(404, "not_found", "No active user with that username");
  await db
    .insert(userAccess)
    .values({ userId: u.id, orgId: a.orgId, roleId: input.roleId, createdBy: a.username, updatedBy: a.username })
    .onConflictDoUpdate({ target: [userAccess.userId, userAccess.orgId], set: { roleId: input.roleId, active: true, updatedBy: a.username, updatedAt: sql`now()` } });
  return one(a, u.id);
}

export async function updateUser(a: Actor, id: number, input: z.infer<typeof UserUpdate>): Promise<UserDTO> {
  const db = await getDb();
  const [acc] = await db.select().from(userAccess).where(and(eq(userAccess.userId, id), eq(userAccess.orgId, a.orgId)));
  if (!acc) throw new ApiError(404, "not_found", "User not found in this entity");
  const role = await roleIn(a.orgId, input.roleId);
  if (id === a.id && !input.active) throw new ApiError(409, "self", "You can't remove your own access");
  if (id === a.id && input.roleId !== acc.roleId) throw new ApiError(409, "self", "You can't change your own role");
  // the mobile number and email can sign in (WhatsApp, reset links): only someone who manages
  // every entity the person works in may change them
  const [u] = await db.select().from(users).where(eq(users.id, id));
  const contactChanged = (input.email !== undefined && input.email !== u.email) || input.phone !== (u.phone?.replace(/[\s-]/g, "") || null);
  if (contactChanged && id !== a.id) {
    const where = await db.select({ orgId: userAccess.orgId }).from(userAccess).where(and(eq(userAccess.userId, id), eq(userAccess.active, true)));
    const managed = new Set(a.entities.filter((e) => e.permissions.includes("users.manage")).map((e) => e.id));
    if (where.some((w) => !managed.has(w.orgId)) || u.isPlatformAdmin)
      throw new ApiError(403, "elsewhere", "This person also works elsewhere, so only they (or an administrator there) can change their mobile number or email");
  }
  const losesManage = !input.active || !role.permissions.includes("users.manage");
  if (losesManage && (await managersLeft(a.orgId, id)) === 0)
    throw new ApiError(409, "last_admin", "At least one active user must be able to manage users");
  try {
    await db.transaction(async (tx) => {
      await tx.update(users).set({ displayName: input.displayName, phone: input.phone, ...(input.email !== undefined ? { email: input.email } : {}), updatedBy: a.username, updatedAt: sql`now()` }).where(eq(users.id, id));
      await tx.update(userAccess).set({ roleId: input.roleId, active: input.active, updatedBy: a.username, updatedAt: sql`now()` }).where(eq(userAccess.id, acc.id));
      // keep the legacy home-entity role in step
      await tx.update(users).set({ roleId: input.roleId }).where(and(eq(users.id, id), eq(users.orgId, a.orgId)));
    });
  } catch (e) {
    conflict(e);
  }
  if (!input.active) await signOutIfNoAccess(id);
  return one(a, id);
}

/** Admin sets a temporary password; also unlocks the account and signs the user out everywhere. */
export async function resetPassword(a: Actor, id: number, input: z.infer<typeof PasswordReset>): Promise<UserDTO> {
  const problem = passwordProblem(input.password);
  if (problem) throw new ApiError(400, "weak_password", problem);
  const db = await getDb();
  const [acc] = await db.select().from(userAccess).where(and(eq(userAccess.userId, id), eq(userAccess.orgId, a.orgId)));
  if (!acc) throw new ApiError(404, "not_found", "User not found");
  await db
    .update(users)
    .set({
      passwordHash: await hashPassword(input.password),
      mustChangePassword: id === a.id ? false : input.mustChangePassword,
      failedLogins: 0,
      lockedUntil: null,
      updatedBy: a.username,
      updatedAt: sql`now()`,
    })
    .where(eq(users.id, id));
  if (id !== a.id) await db.delete(sessions).where(eq(sessions.userId, id));
  return one(a, id);
}

// ---------------- roles (per entity) ----------------

export async function listRoles(a: Actor): Promise<RoleDTO[]> {
  const db = await getDb();
  const rows = await db
    .select({ r: roles, n: sql<number>`(select count(*) from user_access ua where ua.role_id = "roles"."id" and ua.active)` })
    .from(roles)
    .where(eq(roles.orgId, a.orgId))
    .orderBy(sql`${roles.isSystem} desc`, asc(roles.id));
  return rows.map(({ r, n }) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    permissions: r.permissions,
    isSystem: r.isSystem,
    userCount: Number(n),
    updatedBy: r.updatedBy,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

export async function createRole(a: Actor, input: z.infer<typeof RoleInput>): Promise<void> {
  const db = await getDb();
  const code = `custom-${Date.now().toString(36)}`;
  try {
    await db.insert(roles).values({ orgId: a.orgId, code, ...input, createdBy: a.username, updatedBy: a.username });
  } catch (e) {
    conflict(e);
  }
}

export async function updateRole(a: Actor, id: number, input: z.infer<typeof RoleInput>): Promise<void> {
  const db = await getDb();
  const role = await roleIn(a.orgId, id);
  // the built-in Administrator role always keeps every permission
  const permissions = role.code === "admin" ? ADMIN_PERMISSIONS : input.permissions;
  if (role.permissions.includes("users.manage") && !permissions.includes("users.manage") && (await managersLeft(a.orgId, undefined, id)) === 0)
    throw new ApiError(409, "last_admin", "At least one active user must be able to manage users");
  try {
    await db.update(roles).set({ ...input, permissions, updatedBy: a.username, updatedAt: sql`now()` }).where(eq(roles.id, id));
  } catch (e) {
    conflict(e);
  }
}

export async function deleteRole(a: Actor, id: number): Promise<void> {
  const db = await getDb();
  const role = await roleIn(a.orgId, id);
  if (role.isSystem) throw new ApiError(409, "system_role", "Built-in roles can't be deleted");
  const [n] = await db.select({ n: sql<number>`count(*)` }).from(userAccess).where(eq(userAccess.roleId, id));
  if (Number(n.n) > 0) throw new ApiError(409, "in_use", "Move this role's users to another role first");
  await db.delete(roles).where(eq(roles.id, id));
}
