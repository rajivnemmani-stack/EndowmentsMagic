import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { roles, sessions, users } from "@/db/schema";
import type { Actor } from "./auth";
import { hashPassword, passwordProblem } from "./password";
import { ALL_PERMISSIONS, isPermission } from "./permissions";
import { ApiError } from "./repo";
import type { RoleDTO, UserDTO } from "./types";

/**
 * User & role management. Users are never hard-deleted (their name is on past records):
 * deactivate instead. Guard rails: you can't lock yourself out, and the organization always keeps
 * at least one active user who can manage users.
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

export const UserCreate = z.object({
  username,
  displayName: z.string().trim().min(1).max(80),
  phone,
  roleId: z.number().int().positive(),
  password: z.string(),
  /** ask them to choose their own password on first sign-in */
  mustChangePassword: z.boolean().default(true),
});
export const UserUpdate = z.object({
  displayName: z.string().trim().min(1).max(80),
  phone,
  roleId: z.number().int().positive(),
  active: z.boolean(),
});
export const PasswordReset = z.object({ password: z.string(), mustChangePassword: z.boolean().default(true) });
export const RoleInput = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).nullish().transform((v) => v || null),
  permissions: z.array(z.string()).transform((p) => [...new Set(p.filter(isPermission))]),
});

function toUserDTO(u: typeof users.$inferSelect): UserDTO {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    phone: u.phone,
    roleId: u.roleId,
    active: u.active,
    mustChangePassword: u.mustChangePassword,
    locked: !!u.lockedUntil && u.lockedUntil > new Date(),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    createdAt: u.createdAt.toISOString(),
  };
}

function conflict(e: unknown): never {
  const msg = String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message ?? e);
  if (/users_org_username_uq/.test(msg)) throw new ApiError(409, "duplicate", "That username is taken");
  if (/users_org_phone_uq/.test(msg)) throw new ApiError(409, "duplicate", "Another user already has this mobile number");
  if (/roles_org_name_uq|roles_org_code_uq/.test(msg)) throw new ApiError(409, "duplicate", "A role with this name already exists");
  throw e;
}

async function roleIn(orgId: number, roleId: number) {
  const db = await getDb();
  const [r] = await db.select().from(roles).where(and(eq(roles.id, roleId), eq(roles.orgId, orgId)));
  if (!r) throw new ApiError(422, "bad_role", "Pick a role");
  return r;
}

/** Number of active users (optionally excluding one) whose role can manage users. */
async function managersLeft(orgId: number, excludeUserId?: number): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(
      and(
        eq(users.orgId, orgId),
        eq(users.active, true),
        sql`${roles.permissions} ? 'users.manage'`,
        excludeUserId ? ne(users.id, excludeUserId) : undefined,
      ),
    );
  return Number(row.n);
}

// ---------------- users ----------------

export async function listUsers(a: Actor): Promise<UserDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(users).where(eq(users.orgId, a.orgId)).orderBy(asc(users.id));
  return rows.map(toUserDTO);
}

export async function createUser(a: Actor, input: z.infer<typeof UserCreate>): Promise<UserDTO> {
  const problem = passwordProblem(input.password);
  if (problem) throw new ApiError(400, "weak_password", problem);
  await roleIn(a.orgId, input.roleId);
  const db = await getDb();
  try {
    const [u] = await db
      .insert(users)
      .values({
        orgId: a.orgId,
        username: input.username,
        displayName: input.displayName,
        phone: input.phone,
        roleId: input.roleId,
        passwordHash: await hashPassword(input.password),
        mustChangePassword: input.mustChangePassword,
        createdBy: a.username,
      })
      .returning();
    return toUserDTO(u);
  } catch (e) {
    conflict(e);
  }
}

export async function updateUser(a: Actor, id: number, input: z.infer<typeof UserUpdate>): Promise<UserDTO> {
  const db = await getDb();
  const [existing] = await db.select().from(users).where(and(eq(users.id, id), eq(users.orgId, a.orgId)));
  if (!existing) throw new ApiError(404, "not_found", "User not found");
  const role = await roleIn(a.orgId, input.roleId);
  if (id === a.id && !input.active) throw new ApiError(409, "self", "You can't deactivate your own account");
  if (id === a.id && input.roleId !== existing.roleId) throw new ApiError(409, "self", "You can't change your own role");
  const losesManage = !input.active || !role.permissions.includes("users.manage");
  if (losesManage && (await managersLeft(a.orgId, id)) === 0)
    throw new ApiError(409, "last_admin", "At least one active user must be able to manage users");
  try {
    const [u] = await db
      .update(users)
      .set({ ...input, updatedAt: sql`now()` })
      .where(eq(users.id, id))
      .returning();
    if (!input.active) await db.delete(sessions).where(eq(sessions.userId, id)); // signed out immediately
    return toUserDTO(u);
  } catch (e) {
    conflict(e);
  }
}

/** Admin sets a temporary password; also unlocks the account and signs the user out everywhere. */
export async function resetPassword(a: Actor, id: number, input: z.infer<typeof PasswordReset>): Promise<UserDTO> {
  const problem = passwordProblem(input.password);
  if (problem) throw new ApiError(400, "weak_password", problem);
  const db = await getDb();
  const [u] = await db
    .update(users)
    .set({
      passwordHash: await hashPassword(input.password),
      mustChangePassword: id === a.id ? false : input.mustChangePassword,
      failedLogins: 0,
      lockedUntil: null,
      updatedAt: sql`now()`,
    })
    .where(and(eq(users.id, id), eq(users.orgId, a.orgId)))
    .returning();
  if (!u) throw new ApiError(404, "not_found", "User not found");
  if (id !== a.id) await db.delete(sessions).where(eq(sessions.userId, id));
  return toUserDTO(u);
}

// ---------------- roles ----------------

export async function listRoles(a: Actor): Promise<RoleDTO[]> {
  const db = await getDb();
  const rows = await db
    .select({ r: roles, n: sql<number>`(select count(*) from ${users} where ${users.roleId} = ${roles.id})` })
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
  }));
}

export async function createRole(a: Actor, input: z.infer<typeof RoleInput>): Promise<void> {
  const db = await getDb();
  const code = `custom-${Date.now().toString(36)}`;
  try {
    await db.insert(roles).values({ orgId: a.orgId, code, ...input });
  } catch (e) {
    conflict(e);
  }
}

export async function updateRole(a: Actor, id: number, input: z.infer<typeof RoleInput>): Promise<void> {
  const db = await getDb();
  const role = await roleIn(a.orgId, id);
  // the built-in Administrator role always keeps every permission
  const permissions = role.code === "admin" ? ALL_PERMISSIONS : input.permissions;
  if (role.permissions.includes("users.manage") && !permissions.includes("users.manage")) {
    const [others] = await db
      .select({ n: sql<number>`count(*)` })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(users.orgId, a.orgId), eq(users.active, true), ne(roles.id, id), sql`${roles.permissions} ? 'users.manage'`));
    if (Number(others.n) === 0)
      throw new ApiError(409, "last_admin", "At least one active user must be able to manage users");
  }
  try {
    await db.update(roles).set({ ...input, permissions }).where(eq(roles.id, id));
  } catch (e) {
    conflict(e);
  }
}

export async function deleteRole(a: Actor, id: number): Promise<void> {
  const db = await getDb();
  const role = await roleIn(a.orgId, id);
  if (role.isSystem) throw new ApiError(409, "system_role", "Built-in roles can't be deleted");
  const [n] = await db.select({ n: sql<number>`count(*)` }).from(users).where(eq(users.roleId, id));
  if (Number(n.n) > 0) throw new ApiError(409, "in_use", "Move this role's users to another role first");
  await db.delete(roles).where(eq(roles.id, id));
}
