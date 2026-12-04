import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { roles, sessions, users } from "@/db/schema";
import { hashPassword, passwordProblem, verifyPassword } from "./password";
import { isPermission, type Permission } from "./permissions";
import { ApiError, currentOrg } from "./repo";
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

export const SESSION_COOKIE = "tp_session";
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
  orgId: number;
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
type RoleRow = typeof roles.$inferSelect;

function toActor(u: UserRow, r: RoleRow, viaSession: boolean): Actor {
  return {
    id: u.id,
    orgId: u.orgId,
    username: u.username,
    displayName: u.displayName,
    role: { id: r.id, code: r.code, name: r.name },
    permissions: new Set(r.permissions.filter(isPermission)),
    mustChangePassword: u.mustChangePassword,
    viaSession,
  };
}

async function sessionActor(): Promise<Actor | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const [row] = await db
    .select({ s: sessions, u: users, r: roles })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(roles, eq(roles.id, users.roleId))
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
  return toActor(row.u, row.r, true);
}

/** POC mode: the organization's `admin` user (or its first active administrator). */
async function pocActor(): Promise<Actor | null> {
  const db = await getDb();
  const org = await currentOrg();
  const rows = await db
    .select({ u: users, r: roles })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(users.orgId, org.id), eq(users.active, true), eq(roles.code, "admin")))
    .orderBy(sql`${users.username} <> 'admin'`, asc(users.id))
    .limit(1);
  return rows[0] ? toActor(rows[0].u, rows[0].r, false) : null;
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
  };
  if (!me.authRequired) {
    const db = await getDb();
    const rows = await db
      .select({ username: users.username, displayName: users.displayName, role: roles.name })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(and(eq(users.orgId, a.orgId), eq(users.active, true)))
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
  const org = await currentOrg();
  const [u] = await db
    .select()
    .from(users)
    .where(and(eq(users.orgId, org.id), eq(users.username, username.trim().toLowerCase())))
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
  const org = await currentOrg();
  const [u] = await db
    .select()
    .from(users)
    .where(and(eq(users.orgId, org.id), eq(users.username, username), eq(users.active, true)))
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
