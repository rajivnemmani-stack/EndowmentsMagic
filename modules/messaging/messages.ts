import "server-only";
import { and, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { type Executor, getDb } from "@/modules/platform";
import { phoneE164, phoneKey } from "@/modules/platform/client";
import { inbox, outbox } from "./schema";
import { send } from "./providers";
import type { InboxDTO, OutboxDTO } from "./types";

/**
 * Outbox: callers queue a message inside their own transaction (so it exists only if the change
 * that caused it committed), then deliver() sends queued messages after commit, retrying
 * failures a few times. A dedupe key makes "remind this customer today" safe to call twice.
 */

const MAX_ATTEMPTS = 5;

export interface QueueInput {
  orgId: number | null;
  channel: "whatsapp" | "email";
  /** phone (any format) or email address */
  to: string;
  toName?: string | null;
  subject?: string | null;
  body: string;
  template?: string | null;
  templateParams?: string[] | null;
  ref?: string | null;
  dedupeKey?: string | null;
  createdBy?: string;
}

/** Queue a message. Returns null when a message with the same dedupe key already exists. */
export async function queueMessage(db: Executor, m: QueueInput): Promise<{ id: number } | null> {
  const to = m.channel === "whatsapp" ? phoneE164(m.to) : m.to.trim().toLowerCase();
  if (!to) return null;
  const [row] = await db
    .insert(outbox)
    .values({
      orgId: m.orgId,
      channel: m.channel,
      toAddress: to,
      toName: m.toName ?? null,
      subject: m.subject ?? null,
      body: m.body,
      template: m.template ?? null,
      templateParams: m.templateParams ?? null,
      ref: m.ref ?? null,
      dedupeKey: m.dedupeKey ?? null,
      createdBy: m.createdBy ?? "system",
    })
    .onConflictDoNothing()
    .returning({ id: outbox.id });
  if (row) kick();
  return row ?? null;
}

let pending: ReturnType<typeof setTimeout> | null = null;
/** Deliver shortly after the caller's transaction commits (a periodic tick catches anything missed). */
function kick() {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    deliver().catch((e) => console.error("[messaging] deliver failed", e));
  }, 400);
}

/** One-time tokens in links, blanked. */
const hideLinks = (body: string) => body.replace(/([?&]token=)[A-Za-z0-9_-]+/g, "$1(hidden after sending)");

/** Has this phone written to us in the last 24 hours? (WhatsApp then allows free text.) */
async function inWindow(db: Executor, phone: string): Promise<boolean> {
  const key = phoneKey(phone);
  if (!key) return false;
  const rows = await db
    .select({ from: inbox.fromAddress })
    .from(inbox)
    .where(and(eq(inbox.channel, "whatsapp"), gt(inbox.receivedAt, sql`now() - interval '23 hours 30 minutes'`)))
    .orderBy(desc(inbox.receivedAt))
    .limit(500);
  return rows.some((r) => phoneKey(r.from) === key);
}

/** Send what is queued (and retry what failed for a passing reason). Safe to run in parallel. */
export async function deliver(limit = 25): Promise<{ sent: number; failed: number }> {
  const db = await getDb();
  let sent = 0;
  let failed = 0;
  const batch = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(outbox)
      .where(and(eq(outbox.status, "queued"), lt(outbox.attempts, MAX_ATTEMPTS)))
      .orderBy(outbox.id)
      .limit(limit)
      .for("update", { skipLocked: true });
    if (rows.length) await tx.update(outbox).set({ attempts: sql`${outbox.attempts} + 1`, updatedAt: sql`now()` }).where(inArray(outbox.id, rows.map((r) => r.id)));
    return rows;
  });
  for (const m of batch) {
    const r = await send({ channel: m.channel, to: m.toAddress, subject: m.subject, body: m.body, template: m.template, templateParams: m.templateParams, inWindow: m.channel === "whatsapp" && (await inWindow(db, m.toAddress)) });
    if (r.ok) {
      sent++;
      // a sign-in link that really went out is not kept readable here (it would work for whoever reads the list)
      const body = !r.skipped && m.ref?.startsWith("auth:") ? hideLinks(m.body) : m.body;
      await db.update(outbox).set({ status: r.skipped ? "skipped" : "sent", body, provider: r.provider, providerMessageId: r.id, error: r.skipped ?? null, sentAt: sql`now()`, updatedAt: sql`now()` }).where(eq(outbox.id, m.id));
    } else {
      failed++;
      const giveUp = !r.retry || m.attempts + 1 >= MAX_ATTEMPTS;
      await db.update(outbox).set({ status: giveUp ? "failed" : "queued", provider: r.provider, error: r.error, updatedAt: sql`now()` }).where(eq(outbox.id, m.id));
    }
  }
  return { sent, failed };
}

/** A delivery receipt from the provider (sent → delivered → read, or failed). Never goes backwards. */
export async function applyStatus(providerMessageId: string, status: "sent" | "delivered" | "read" | "failed", error?: string | null): Promise<void> {
  const db = await getDb();
  const order = { queued: 0, skipped: 0, sent: 1, delivered: 2, read: 3, failed: 4 } as const;
  const [m] = await db.select().from(outbox).where(eq(outbox.providerMessageId, providerMessageId));
  if (!m || (status !== "failed" && order[status] <= order[m.status])) return;
  await db.update(outbox).set({ status, error: error ?? m.error, updatedAt: sql`now()` }).where(eq(outbox.id, m.id));
}

/** Store an incoming message once (a webhook delivered twice is ignored: returns null). */
export async function recordInbound(m: { orgId: number | null; channel: "whatsapp" | "email"; from: string; fromName?: string | null; body: string; providerMessageId?: string | null; raw?: unknown }): Promise<{ id: number } | null> {
  const db = await getDb();
  const [row] = await db
    .insert(inbox)
    .values({ orgId: m.orgId, channel: m.channel, fromAddress: m.channel === "whatsapp" ? phoneE164(m.from) : m.from.toLowerCase(), fromName: m.fromName ?? null, body: m.body, providerMessageId: m.providerMessageId ?? null, raw: m.raw ?? null })
    .onConflictDoNothing()
    .returning({ id: inbox.id });
  return row ?? null;
}

/** Note what the system did with an incoming message (shown on the Messages screen). */
export async function setInboundOutcome(id: number, outcome: string, orgId?: number | null): Promise<void> {
  const db = await getDb();
  await db.update(inbox).set({ outcome, ...(orgId !== undefined ? { orgId } : {}) }).where(eq(inbox.id, id));
}

const toOutboxDTO = (m: typeof outbox.$inferSelect): OutboxDTO => ({
  id: m.id,
  channel: m.channel,
  to: m.toAddress,
  toName: m.toName,
  subject: m.subject,
  body: m.body,
  template: m.template,
  ref: m.ref,
  status: m.status,
  provider: m.provider,
  error: m.error,
  attempts: m.attempts,
  createdBy: m.createdBy,
  createdAt: m.createdAt.toISOString(),
  sentAt: m.sentAt?.toISOString() ?? null,
});

/** Platform mail (sign-in links, invitations), newest first: for platform operators only. */
export async function listPlatformMessages(limit = 50): Promise<OutboxDTO[]> {
  const db = await getDb();
  return (await db.select().from(outbox).where(isNull(outbox.orgId)).orderBy(desc(outbox.id)).limit(limit)).map(toOutboxDTO);
}

/** Messages of an entity, newest first: what went out and what came in. */
export async function listMessages(orgId: number, f: { phone?: string; limit?: number } = {}): Promise<{ outbox: OutboxDTO[]; inbox: InboxDTO[] }> {
  const db = await getDb();
  const limit = f.limit ?? 200;
  const key = f.phone ? phoneKey(f.phone) : null;
  const [outRows, inRows] = await Promise.all([
    db.select().from(outbox).where(eq(outbox.orgId, orgId)).orderBy(desc(outbox.id)).limit(key ? 2000 : limit),
    db.select().from(inbox).where(eq(inbox.orgId, orgId)).orderBy(desc(inbox.id)).limit(key ? 2000 : limit),
  ]);
  const mine = <T extends { toAddress?: string; fromAddress?: string }>(r: T) => !key || phoneKey(r.toAddress ?? r.fromAddress ?? "") === key;
  return {
    outbox: outRows.filter(mine).slice(0, limit).map(toOutboxDTO),
    inbox: inRows.filter(mine).slice(0, limit).map((m) => ({ id: m.id, channel: m.channel, from: m.fromAddress, fromName: m.fromName, body: m.body, receivedAt: m.receivedAt.toISOString(), outcome: m.outcome })),
  };
}
