import "server-only";
import type { Executor } from "@/modules/platform";
import { hashPassword } from "./password";
import { and, eq, inArray } from "drizzle-orm";
import type { BusinessKind } from "./business";
import { ADMIN_PERMISSIONS, OLD_TRADE_STAFF, SEED_USERS, SYSTEM_ROLES, TRADE_ROLES } from "./permissions";
import { roles, userAccess, users } from "./schema";

/**
 * Built-in roles for an entity, by kind of business. Roles added in later releases appear for old
 * entities too, and the Administrator / Owner always holds every permission (including new ones and
 * final approval). A trading business first set up with the temple's roles is moved to its own:
 * built-in roles nobody changed get the trade name and rights, and temple-only ones nobody holds
 * are removed (one someone still holds is kept, so no one loses access). Idempotent.
 */
export async function ensureSystemRoles(db: Executor, orgId: number, kind: BusinessKind = "temple"): Promise<void> {
  const preset = kind === "trade" ? TRADE_ROLES : SYSTEM_ROLES;
  if (kind === "trade") {
    for (const r of TRADE_ROLES) {
      const temple = SYSTEM_ROLES.find((s) => s.code === r.code);
      if (temple && temple.name !== r.name)
        await db
          .update(roles)
          .set({ name: r.name, description: r.description, permissions: r.permissions })
          .where(and(eq(roles.orgId, orgId), eq(roles.code, r.code), eq(roles.isSystem, true), eq(roles.name, temple.name)));
    }
    // Staff rights narrowed in a later release: an unchanged Staff role follows
    const staff = TRADE_ROLES.find((r) => r.code === "staff")!;
    const [mine] = await db.select({ id: roles.id, permissions: roles.permissions }).from(roles).where(and(eq(roles.orgId, orgId), eq(roles.code, "staff"), eq(roles.isSystem, true)));
    const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
    if (mine && OLD_TRADE_STAFF.some((old) => same(mine.permissions as string[], old)))
      await db.update(roles).set({ permissions: staff.permissions, description: staff.description }).where(eq(roles.id, mine.id));
    const templeOnly = SYSTEM_ROLES.map((r) => r.code).filter((c) => !TRADE_ROLES.some((t) => t.code === c));
    const unused = await db
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.orgId, orgId), eq(roles.isSystem, true), inArray(roles.code, templeOnly)));
    if (unused.length) {
      const ids = unused.map((r) => r.id);
      const held = new Set([
        ...(await db.select({ id: users.roleId }).from(users).where(inArray(users.roleId, ids))).map((r) => r.id),
        ...(await db.select({ id: userAccess.roleId }).from(userAccess).where(inArray(userAccess.roleId, ids))).map((r) => r.id),
      ]);
      const drop = ids.filter((id) => !held.has(id));
      if (drop.length) await db.delete(roles).where(and(eq(roles.orgId, orgId), inArray(roles.id, drop)));
    }
  }
  await db.insert(roles).values(preset.map((r) => ({ ...r, orgId, isSystem: true }))).onConflictDoNothing();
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
