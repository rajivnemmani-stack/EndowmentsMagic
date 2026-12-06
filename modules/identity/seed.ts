import "server-only";
import { and, eq } from "drizzle-orm";
import type { Executor } from "@/modules/platform";
import { hashPassword } from "./password";
import { ADMIN_PERMISSIONS, SEED_USERS, SYSTEM_ROLES } from "./permissions";
import { roles, userAccess, users } from "./schema";

/**
 * Built-in roles for an entity. Roles added in later releases appear for old entities too, and the
 * Administrator always holds every permission (including new ones and final approval). Idempotent.
 */
export async function ensureSystemRoles(db: Executor, orgId: number): Promise<void> {
  await db.insert(roles).values(SYSTEM_ROLES.map((r) => ({ ...r, orgId, isSystem: true }))).onConflictDoNothing();
  await db.update(roles).set({ permissions: ADMIN_PERMISSIONS }).where(and(eq(roles.orgId, orgId), eq(roles.code, "admin")));
}

/** Demo / test logins (usernames are global), with access to this entity. Never used in production. */
export async function seedTestUsers(db: Executor, orgId: number): Promise<void> {
  const roleByCode = new Map((await db.select().from(roles).where(eq(roles.orgId, orgId))).map((r) => [r.code, r.id]));
  for (const u of SEED_USERS) {
    const roleId = roleByCode.get(u.role);
    if (!roleId) continue;
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.username, u.username));
    if (exists) continue;
    const [row] = await db
      .insert(users)
      .values({ orgId, username: u.username, displayName: u.displayName, roleId, passwordHash: await hashPassword(u.password), isPlatformAdmin: u.role === "admin", createdBy: "system" })
      .onConflictDoNothing()
      .returning();
    if (row) await db.insert(userAccess).values({ userId: row.id, orgId, roleId }).onConflictDoNothing();
  }
}

/** One login (demo / onboarding), with a mobile number for WhatsApp. Idempotent by username. */
export async function seedUser(db: Executor, orgId: number, u: { username: string; displayName: string; role: string; password: string; phone?: string | null; email?: string | null }): Promise<number> {
  const [role] = await db.select().from(roles).where(and(eq(roles.orgId, orgId), eq(roles.code, u.role)));
  if (!role) throw new Error(`role ${u.role} missing in entity ${orgId}`);
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.username, u.username));
  if (exists) return exists.id;
  const [row] = await db
    .insert(users)
    .values({ orgId, username: u.username, displayName: u.displayName, roleId: role.id, phone: u.phone ?? null, email: u.email ?? null, passwordHash: await hashPassword(u.password), createdBy: "system" })
    .returning();
  await db.insert(userAccess).values({ userId: row.id, orgId, roleId: role.id }).onConflictDoNothing();
  return row.id;
}

/** Give a user a role in an entity (e.g. the creator of a new entity becomes its administrator). */
export async function grantRole(db: Executor, userId: number, orgId: number, roleCode: string): Promise<void> {
  const [role] = await db.select().from(roles).where(and(eq(roles.orgId, orgId), eq(roles.code, roleCode)));
  if (!role) throw new Error(`role ${roleCode} missing in entity ${orgId}`);
  await db
    .insert(userAccess)
    .values({ userId, orgId, roleId: role.id })
    .onConflictDoUpdate({ target: [userAccess.userId, userAccess.orgId], set: { roleId: role.id, active: true } });
}

/** The first administrator of a fresh production install; must choose a new password at first sign-in. */
export async function createFirstAdmin(db: Executor, orgId: number, username: string, password: string): Promise<void> {
  if (password.length < 12) throw new Error("BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters");
  const [admin] = await db.select().from(roles).where(and(eq(roles.orgId, orgId), eq(roles.code, "admin")));
  const [row] = await db
    .insert(users)
    .values({ orgId, username, displayName: "Administrator", roleId: admin.id, passwordHash: await hashPassword(password), mustChangePassword: true, isPlatformAdmin: true, createdBy: "system" })
    .onConflictDoNothing()
    .returning();
  if (row) await db.insert(userAccess).values({ userId: row.id, orgId, roleId: admin.id }).onConflictDoNothing();
}
