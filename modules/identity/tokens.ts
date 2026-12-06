import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { queueMessage } from "@/modules/messaging";
import { ApiError, type Executor, getDb } from "@/modules/platform";
import { sessions, authTokens, users } from "./schema";
import { sha256, startSession } from "./auth";
import { hashPassword, passwordProblem } from "./password";

/**
 * One-time links sent by email: "reset your password" and "you are invited, choose a password".
 *
 *  - The link carries 32 random bytes; only their sha256 is stored, so a database leak can't be
 *    turned into working links. A token works once (claimed atomically) and only until it expires.
 *  - Asking for a reset answers the same whether or not the email belongs to anyone, and the work
 *    is done after the answer is sent, so neither the words nor the timing reveal who has an account.
 *  - Emails go through the outbox like every other message. Without an email provider they are
 *    recorded only, and platform operators can open the links from the Messages screen.
 */

export type TokenPurpose = "reset" | "invite";

const LIFETIME_MS: Record<TokenPurpose, number> = { reset: 60 * 60_000, invite: 7 * 86400_000 };

/** The outbox `ref` of sign-in emails; their links are blanked once a real provider has sent them. */
export const AUTH_MAIL_REF = { reset: "auth:reset", invite: "auth:invite" } as const;

const linkFor = (origin: string, purpose: TokenPurpose, token: string) => `${origin}/${purpose === "reset" ? "reset" : "invite"}?token=${token}`;

/** A fresh link for this person and purpose; earlier unused links for the same purpose stop working. */
async function issue(db: Executor, userId: number, purpose: TokenPurpose): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.update(authTokens).set({ usedAt: sql`now()` }).where(and(eq(authTokens.userId, userId), eq(authTokens.purpose, purpose), isNull(authTokens.usedAt)));
  await db.insert(authTokens).values({ userId, purpose, tokenHash: sha256(token), expiresAt: new Date(Date.now() + LIFETIME_MS[purpose]) });
  return token;
}

/**
 * Forgot password: if an active account has this email, email it a reset link (valid one hour).
 * Says nothing either way; call it after the response has gone out.
 */
export async function sendPasswordReset(email: string, origin: string): Promise<void> {
  const db = await getDb();
  const address = email.trim().toLowerCase();
  const [u] = await db.select().from(users).where(and(eq(users.email, address), eq(users.active, true))).limit(1);
  if (!u?.email) return;
  await db.transaction(async (tx) => {
    const token = await issue(tx, u.id, "reset");
    await queueMessage(tx, {
      orgId: null,
      channel: "email",
      to: u.email!,
      toName: u.displayName,
      subject: "Reset your password",
      body: [
        `Hello ${u.displayName},`,
        "",
        "Someone (hopefully you) asked to reset the password of your account.",
        `Your username is: ${u.username}`,
        "",
        "Choose a new password here (the link works once, for one hour):",
        linkFor(origin, "reset", token),
        "",
        "If you did not ask for this, ignore this email: your password stays the same.",
      ].join("\n"),
      ref: AUTH_MAIL_REF.reset,
      createdBy: "system",
    });
  });
}

/** Invitation for a new account: a link to choose their own password (valid 7 days). */
export async function sendInvite(db: Executor, userId: number, origin: string, business: string, by: string): Promise<void> {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u?.email) throw new ApiError(422, "no_email", "Add an email address to send an invitation");
  const token = await issue(db, u.id, "invite");
  await queueMessage(db, {
    orgId: null,
    channel: "email",
    to: u.email,
    toName: u.displayName,
    subject: `You're invited to ${business}`,
    body: [
      `Hello ${u.displayName},`,
      "",
      `An account has been made for you at ${business}.`,
      `Your username is: ${u.username}`,
      "",
      "Choose your password here to start (the link works once, for 7 days):",
      linkFor(origin, "invite", token),
    ].join("\n"),
    ref: AUTH_MAIL_REF.invite,
    createdBy: by,
  });
}

/** The live token row for a link, or null (unknown, used, expired, or the account is closed). */
async function find(db: Executor, token: string, purpose: TokenPurpose) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const hash = sha256(token);
  const [row] = await db
    .select({ t: authTokens, u: users })
    .from(authTokens)
    .innerJoin(users, eq(users.id, authTokens.userId))
    .where(and(eq(authTokens.tokenHash, hash), eq(authTokens.purpose, purpose)))
    .limit(1);
  // the index lookup already matched the hash; compare again in constant time all the same
  if (!row || !timingSafeEqual(Buffer.from(row.t.tokenHash), Buffer.from(hash))) return null;
  if (row.t.usedAt || row.t.expiresAt <= new Date() || !row.u.active) return null;
  return row;
}

const expired = () => new ApiError(410, "link_expired", "This link has expired or was already used. Ask for a new one.");

/** What the link page shows before the password is chosen. */
export async function checkLink(token: string, purpose: TokenPurpose): Promise<{ username: string; displayName: string }> {
  const row = await find(await getDb(), token, purpose);
  if (!row) throw expired();
  return { username: row.u.username, displayName: row.u.displayName };
}

/**
 * Choose a password through a link. The link is used up in the same transaction (a second click
 * or a parallel request gets "expired"), the account is unlocked, every other session is signed
 * out, and this browser is signed in.
 */
export async function redeemLink(token: string, purpose: TokenPurpose, password: string, userAgent: string | null): Promise<void> {
  const problem = passwordProblem(password);
  if (problem) throw new ApiError(400, "weak_password", problem);
  const hash = await hashPassword(password);
  const db = await getDb();
  const userId = await db.transaction(async (tx) => {
    const row = await find(tx, token, purpose);
    if (!row) throw expired();
    const [claimed] = await tx.update(authTokens).set({ usedAt: sql`now()` }).where(and(eq(authTokens.id, row.t.id), isNull(authTokens.usedAt))).returning({ id: authTokens.id });
    if (!claimed) throw expired();
    await tx
      .update(users)
      .set({ passwordHash: hash, mustChangePassword: false, failedLogins: 0, lockedUntil: null, updatedBy: row.u.username, updatedAt: sql`now()` })
      .where(eq(users.id, row.u.id));
    await tx.delete(sessions).where(eq(sessions.userId, row.u.id));
    return row.u.id;
  });
  await startSession(userId, userAgent);
}
