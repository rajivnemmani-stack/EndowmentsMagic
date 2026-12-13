import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { ApiError, getDb, getOrg } from "@/modules/platform";
import { phoneKey } from "@/modules/platform/client";
import { organizations, tenants } from "@/modules/platform/schema";
import { roles, sessions, userAccess, users } from "./schema";
import { hashPassword, passwordProblem, verifyPassword } from "./password";
import { isPermission, type Permission } from "./permissions";
import { permissionsFor } from "./plans";
import type { MeDTO } from "./types";

/**
 * Authentication & authorisation.
 *
 *  - Users sign in with username + password → an opaque random token in an httpOnly cookie;
 *    only its sha256 is stored (table `sessions`), so sessions can be listed and revoked.
 *  - Every API route calls `requireUser("some.permission")`. That is the security boundary —
 *    hiding buttons in the UI is only convenience.
 *  - POC mode (AUTH_REQUIRED=false, the default outside production): no login needed; requests
 *    without a session act as the `admin` user, and you can switch to any user to test roles.
 *    Production defaults to AUTH_REQUIRED=true.
 */

const SESSION_COOKIE = "tp_session";
/** which entity the user is working in (validated against their access on every request) */
const ENTITY_COOKIE = "tp_entity";
const SESSION_DAYS = 7;
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 5;

export function authRequired(): boolean {
  const v = process.env.AUTH_REQUIRED?.toLowerCase();
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  return process.env.NODE_ENV === "production";
}

export interface Actor {
  id: number;
  /** the active entity: every query and write is scoped to it */
  orgId: number;
  /** the business (tenant) of the active entity, its plan and modules */
  tenant: { id: number; name: string; plan: string; modules: string[]; suspended: boolean };
  /** the entities of the active business this person may work in, with their role there (already limited to the plan) */
  entities: { id: number; name: string; role: string; permissions: Permission[] }[];
  /** businesses this person can open (more than one only for platform operators and shared staff) */
  tenants: { id: number; name: string; entityId: number }[];
  /** runs the platform: creates businesses and sets their modules */
  isPlatformAdmin: boolean;
  email: string | null;
  /** mobile number on file (WhatsApp from it acts as this person) */
  phone: string | null;
  username: string;
  displayName: string;
  role: { id: number; code: string; name: string };
  permissions: Set<Permission>;
  mustChangePassword: boolean;
  /** true = came from a real session cookie (not the POC fallback) */
  viaSession: boolean;
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type UserRow = typeof users.$inferSelect;

/** Build the actor for a user: their entities, the active one (cookie), and their role there. */
async function resolveActor(u: UserRow, viaSession: boolean): Promise<Actor | null> {
  // a replayed offline action names the entity it was done in; it must land there or nowhere
  const pinned = (await headers()).get("x-tp-entity");
  const wanted = Number(pinned ?? (await cookies()).get(ENTITY_COOKIE)?.value);
  return buildActor(u, viaSession, wanted, pinned);
}

/**
 * The same person acting outside a browser (a WhatsApp message they sent), in one entity, with
 * exactly the permissions they would have on screen there. Null if they can't work in it.
 */
export async function actorFor(userId: number, orgId: number): Promise<Actor | null> {
  const db = await getDb();
  const [u] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.active, true)));
  if (!u) return null;
  const a = await buildActor(u, false, orgId, null);
  return a && a.orgId === orgId ? a : null;
}

/** Active users with this mobile number (last 10 digits), with the entities they can work in. */
export async function usersByPhone(phone: string): Promise<{ userId: number; displayName: string; orgIds: number[] }[]> {
  const key = phoneKey(phone);
  if (!key) return [];
  const db = await getDb();
  const rows = await db
    .select({ u: users, orgId: userAccess.orgId })
    .from(users)
    .innerJoin(userAccess, and(eq(userAccess.userId, users.id), eq(userAccess.active, true)))
    .where(eq(users.active, true));
  const out = new Map<number, { userId: number; displayName: string; orgIds: number[] }>();
  for (const r of rows) {
    if (phoneKey(r.u.phone) !== key) continue;
    const e = out.get(r.u.id) ?? { userId: r.u.id, displayName: r.u.displayName, orgIds: [] };
    e.orgIds.push(r.orgId);
    out.set(r.u.id, e);
  }
  return [...out.values()];
}

export async function userIdByUsername(username: string): Promise<number | null> {
  const db = await getDb();
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.username, username));
  return u?.id ?? null;
}

/** Users of an entity who have a mobile number on file. */
export async function usersWithPhone(orgId: number): Promise<{ userId: number; phone: string }[]> {
  const db = await getDb();
  const rows = await db
    .select({ id: users.id, phone: users.phone })
    .from(users)
    .innerJoin(userAccess, and(eq(userAccess.userId, users.id), eq(userAccess.active, true), eq(userAccess.orgId, orgId)))
    .where(eq(users.active, true));
  return rows.filter((r): r is { id: number; phone: string } => !!phoneKey(r.phone)).map((r) => ({ userId: r.id, phone: r.phone }));
}

async function buildActor(u: UserRow, viaSession: boolean, wanted: number, pinned: string | null): Promise<Actor | null> {
  const db = await getDb();
  const all = await db
    .select({ org: organizations, role: roles, tenant: tenants })
    .from(userAccess)
    .innerJoin(organizations, eq(organizations.id, userAccess.orgId))
    .innerJoin(tenants, eq(tenants.id, organizations.tenantId))
    .innerJoin(roles, eq(roles.id, userAccess.roleId))
    .where(and(eq(userAccess.userId, u.id), eq(userAccess.active, true)))
    .orderBy(asc(organizations.id));
  if (!all.length) return null;
  if (pinned && !all.some((x) => String(x.org.id) === pinned)) throw new ApiError(403, "forbidden", "You no longer have access to the entity this was entered in");
  const active = all.find((r) => r.org.id === wanted) ?? all.find((r) => r.org.id === u.orgId) ?? all[0];
  // only the active business is visible; its plan limits what any role can do there
  const t = active.tenant;
  const rows = all.filter((r) => r.tenant.id === t.id);
  const allowed = t.status === "active" ? permissionsFor(t.modules ?? []) : new Set<Permission>();
  const within = (perms: string[]) => perms.filter(isPermission).filter((p) => allowed.has(p));
  const tenantList = new Map<number, { id: number; name: string; entityId: number }>();
  for (const r of all) if (!tenantList.has(r.tenant.id)) tenantList.set(r.tenant.id, { id: r.tenant.id, name: r.tenant.name, entityId: r.org.id });
  return {
    id: u.id,
    orgId: active.org.id,
    tenant: { id: t.id, name: t.name, plan: t.plan, modules: t.modules ?? [], suspended: t.status !== "active" },
    entities: rows.map((r) => ({ id: r.org.id, name: r.org.name, role: r.role.name, permissions: within(r.role.permissions) })),
    tenants: [...tenantList.values()],
    isPlatformAdmin: u.isPlatformAdmin,
    email: u.email,
    phone: u.phone,
    username: u.username,
    displayName: u.displayName,
    role: { id: active.role.id, code: active.role.code, name: active.role.name },
    permissions: new Set(within(active.role.permissions)),
    mustChangePassword: u.mustChangePassword,
    viaSession,
  };
}

async function sessionActor(): Promise<Actor | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const [row] = await db
    .select({ s: sessions, u: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), gt(sessions.expiresAt, sql`now()`)))
    .limit(1);
  if (!row || !row.u.active) return null;
  // sliding expiry, written at most once an hour
  if (Date.now() - row.s.lastSeenAt.getTime() > 3600_000) {
    await db
      .update(sessions)
      .set({ lastSeenAt: sql`now()`, expiresAt: sql`now() + make_interval(days => ${SESSION_DAYS})` })
      .where(eq(sessions.id, row.s.id));
  }
  return resolveActor(row.u, true);
}

/**
 * POC mode: the user named by POC_USER (`npm run dev` opens the demo trader), else `admin`, else
 * the first active administrator anywhere.
 */
async function pocActor(): Promise<Actor | null> {
  const db = await getDb();
  const wanted = process.env.POC_USER?.trim().toLowerCase();
  if (wanted) {
    const [u] = await db.select().from(users).where(and(eq(users.username, wanted), eq(users.active, true))).limit(1);
    if (u) return resolveActor(u, false);
  }
  const rows = await db
    .select({ u: users })
    .from(users)
    .innerJoin(userAccess, and(eq(userAccess.userId, users.id), eq(userAccess.active, true)))
    .innerJoin(roles, eq(roles.id, userAccess.roleId))
    .where(and(eq(users.active, true), eq(roles.code, "admin")))
    .orderBy(sql`${users.username} <> 'admin'`, asc(users.id))
    .limit(1);
  return rows[0] ? resolveActor(rows[0].u, false) : null;
}

/** The same person working in another of their entities (e.g. approving a request made there). */
export function actorIn(a: Actor, orgId: number): Actor {
  const e = a.entities.find((x) => x.id === orgId);
  if (!e) throw new ApiError(403, "forbidden", "You don't have access to that entity");
  return { ...a, orgId, role: { ...a.role, name: e.role }, permissions: new Set(e.permissions) };
}

/** Switch the active entity: one of the active business, or the entry entity of another business the user can open. */
export async function setEntity(a: Actor, orgId: number): Promise<void> {
  if (!a.entities.some((e) => e.id === orgId) && !a.tenants.some((t) => t.entityId === orgId)) throw new ApiError(403, "forbidden", "You don't have access to that entity");
  await rememberEntity(orgId);
}

/** The entity this browser works in from the next request on (access is checked on every request). */
export async function rememberEntity(orgId: number): Promise<void> {
  (await cookies()).set(ENTITY_COOKIE, String(orgId), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 365 * 86400 });
}

export async function currentActor(): Promise<Actor | null> {
  return (await sessionActor()) ?? (authRequired() ? null : await pocActor());
}

/** The guard every API route uses. 401 = not signed in, 403 = signed in but not allowed. */
export async function requireUser(permission?: Permission, opts: { allowPasswordChange?: boolean } = {}): Promise<Actor> {
  const a = await currentActor();
  if (!a) throw new ApiError(401, "unauthenticated", "Please sign in");
  if (a.mustChangePassword && a.viaSession && !opts.allowPasswordChange)
    throw new ApiError(403, "must_change_password", "Please set a new password first");
  if (permission && !a.permissions.has(permission))
    throw new ApiError(403, "forbidden", "Your role does not allow this");
  return a;
}

export async function meDTO(a: Actor): Promise<MeDTO> {
  const me: MeDTO = {
    id: a.id,
    username: a.username,
    displayName: a.displayName,
    role: a.role,
    permissions: [...a.permissions],
    mustChangePassword: a.mustChangePassword && a.viaSession,
    authRequired: authRequired(),
    viaSession: a.viaSession,
    entity: (({ id, name, role }) => ({ id, name, role }))(a.entities.find((e) => e.id === a.orgId)!),
    entities: a.entities.map(({ id, name, role }) => ({ id, name, role })),
    org: await getOrg(a.orgId),
    tenant: a.tenant,
    tenants: a.tenants,
    isPlatformAdmin: a.isPlatformAdmin,
    email: a.email,
    phone: a.phone,
  };
  if (!me.authRequired) {
    const db = await getDb();
    const rows = await db
      .select({ username: users.username, displayName: users.displayName, role: roles.name })
      .from(users)
      .innerJoin(userAccess, and(eq(userAccess.userId, users.id), eq(userAccess.orgId, a.orgId), eq(userAccess.active, true)))
      .innerJoin(roles, eq(roles.id, userAccess.roleId))
      .where(eq(users.active, true))
      .orderBy(asc(users.id));
    me.switchable = rows;
  }
  return me;
}

/** Sign this person in on this browser (a new session cookie). */
export async function startSession(userId: number, userAgent: string | null) {
  const db = await getDb();
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.insert(sessions).values({ userId, tokenHash: sha256(token), expiresAt: expires, userAgent: userAgent?.slice(0, 300) ?? null });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
  });
}

/** Sign in with a username or an email address. */
export async function login(username: string, password: string, userAgent: string | null): Promise<void> {
  const db = await getDb();
  const name = username.trim().toLowerCase();
  const [u] = await db
    .select()
    .from(users)
    .where(name.includes("@") ? eq(users.email, name) : eq(users.username, name))
    .limit(1);
  const wrong = new ApiError(401, "bad_credentials", "Wrong username or password");
  if (!u) {
    await hashPassword(password); // same timing whether or not the user exists
    throw wrong;
  }
  if (u.lockedUntil && u.lockedUntil > new Date())
    throw new ApiError(429, "locked", `Too many wrong attempts. Try again after ${u.lockedUntil.toLocaleTimeString("en-IN")}, or ask an admin to reset your password.`);
  if (!(await verifyPassword(password, u.passwordHash))) {
    const failed = u.failedLogins + 1;
    await db
      .update(users)
      .set(
        failed >= MAX_FAILED_LOGINS
          ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) }
          : { failedLogins: failed },
      )
      .where(eq(users.id, u.id));
    throw wrong;
  }
  if (!u.active) throw new ApiError(403, "inactive", "This account is deactivated. Contact your administrator.");
  // the right password, but no business to work in any more (the owner removed them): say so, rather
  // than signing in to nothing and landing back on this screen without a word
  const [access] = await db.select({ id: userAccess.id }).from(userAccess).where(and(eq(userAccess.userId, u.id), eq(userAccess.active, true))).limit(1);
  if (!access) throw new ApiError(403, "no_access", "Your access was removed. Ask the owner of the business to add you again.");
  await db.update(users).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: sql`now()` }).where(eq(users.id, u.id));
  await startSession(u.id, userAgent);
}

/** POC only: become another user without their password, to test what each role sees. */
export async function switchUser(username: string, userAgent: string | null): Promise<void> {
  if (authRequired()) throw new ApiError(403, "forbidden", "Switching users is only available when AUTH_REQUIRED=false");
  const db = await getDb();
  const [u] = await db
    .select()
    .from(users)
    .where(and(eq(users.username, username), eq(users.active, true)))
    .limit(1);
  if (!u) throw new ApiError(404, "not_found", "No such active user");
  await logout();
  await startSession(u.id, userAgent);
}

export async function logout(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.delete(sessions).where(eq(sessions.tokenHash, sha256(token)));
  }
  jar.delete(SESSION_COOKIE);
}

export async function changeOwnPassword(a: Actor, current: string, next: string): Promise<void> {
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.id, a.id));
  if (!u || !(await verifyPassword(current, u.passwordHash)))
    throw new ApiError(400, "bad_credentials", "Current password is wrong");
  const problem = passwordProblem(next);
  if (problem) throw new ApiError(400, "weak_password", problem);
  if (next === current) throw new ApiError(400, "same_password", "Choose a different password");
  await db
    .update(users)
    .set({ passwordHash: await hashPassword(next), mustChangePassword: false, updatedAt: sql`now()` })
    .where(eq(users.id, a.id));
  // sign out everywhere else
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, a.id), token ? sql`${sessions.tokenHash} <> ${sha256(token)}` : undefined));
}
