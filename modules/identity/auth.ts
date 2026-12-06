import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { ApiError, getDb, getOrg } from "@/modules/platform";
import { organizations } from "@/modules/platform/schema";
import { roles, sessions, userAccess, users } from "./schema";
import { hashPassword, passwordProblem, verifyPassword } from "./password";
import { isPermission, type Permission } from "./permissions";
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
  /** all entities this person may work in, with their role there */
  entities: { id: number; name: string; role: string; permissions: Permission[] }[];
  username: string;
  displayName: string;
  role: { id: number; code: string; name: string };
  permissions: Set<Permission>;
  mustChangePassword: boolean;
  /** true = came from a real session cookie (not the POC fallback) */
  viaSession: boolean;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

type UserRow = typeof users.$inferSelect;

/** Build the actor for a user: their entities, the active one (cookie), and their role there. */
async function resolveActor(u: UserRow, viaSession: boolean): Promise<Actor | null> {
  const db = await getDb();
  const rows = await db
    .select({ org: organizations, role: roles })
    .from(userAccess)
    .innerJoin(organizations, eq(organizations.id, userAccess.orgId))
    .innerJoin(roles, eq(roles.id, userAccess.roleId))
    .where(and(eq(userAccess.userId, u.id), eq(userAccess.active, true)))
    .orderBy(asc(organizations.id));
  if (!rows.length) return null;
  // a replayed offline action names the entity it was done in; it must land there or nowhere
  const pinned = (await headers()).get("x-tp-entity");
  if (pinned) {
    const r = rows.find((x) => String(x.org.id) === pinned);
    if (!r) throw new ApiError(403, "forbidden", "You no longer have access to the entity this was entered in");
  }
  const wanted = Number(pinned ?? (await cookies()).get(ENTITY_COOKIE)?.value);
  const active = rows.find((r) => r.org.id === wanted) ?? rows.find((r) => r.org.id === u.orgId) ?? rows[0];
  return {
    id: u.id,
    orgId: active.org.id,
    entities: rows.map((r) => ({ id: r.org.id, name: r.org.name, role: r.role.name, permissions: r.role.permissions.filter(isPermission) })),
    username: u.username,
    displayName: u.displayName,
    role: { id: active.role.id, code: active.role.code, name: active.role.name },
    permissions: new Set(active.role.permissions.filter(isPermission)),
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
      .set({ lastSeenAt: sql`now()`, expiresAt: sql`now() + interval '${sql.raw(String(SESSION_DAYS))} days'` })
      .where(eq(sessions.id, row.s.id));
  }
  return resolveActor(row.u, true);
}

/** POC mode: the `admin` user (or the first active administrator anywhere). */
async function pocActor(): Promise<Actor | null> {
  const db = await getDb();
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

/** Switch the active entity (must be one the user can access). */
export async function setEntity(a: Actor, orgId: number): Promise<void> {
  if (!a.entities.some((e) => e.id === orgId)) throw new ApiError(403, "forbidden", "You don't have access to that entity");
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

async function startSession(userId: number, userAgent: string | null) {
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

export async function login(username: string, password: string, userAgent: string | null): Promise<void> {
  const db = await getDb();
  const [u] = await db
    .select()
    .from(users)
    .where(eq(users.username, username.trim().toLowerCase()))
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
