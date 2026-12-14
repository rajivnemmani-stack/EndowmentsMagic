import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import type { Actor } from "@/modules/identity";
import { ApiError, assertNotFuture, type Executor, nextDocNo, type Tx } from "@/modules/platform";
import { r2 } from "@/modules/platform/client";
import { lockClient, partyFact } from "@/modules/parties";
import { accountFacts, post, reverse } from "@/modules/finance";
import { customerAdvances, duePayments, dues } from "./schema";

/**
 * One customer's money at a time: money coming in and a bill using their advance both take this
 * first, so a payment and a bill made at the same moment always see each other.
 */
export async function lockCustomer(tx: Tx, orgId: number, clientId: number): Promise<void> {
  await lockClient(tx, orgId, clientId);
}

/**
 * A customer's advance: money they paid beyond what they owed (rare, but real: paying ahead of
 * an order). It is kept for them and their next bills use it up, oldest advance first and oldest
 * bill first (what they owed before the app goes first, as with any money they pay).
 *
 *  Advance in       Dr cash / bank   Cr customer          (a receipt: their account is in their favour)
 *  Used by a bill   no entry: the bill's due is marked paid from the advance (the money came in already)
 *  Bill cancelled   the part used goes back to the advance, for their other or next bills
 */

const isOld = (d: { docNo: string; billNo: string | null }) => d.billNo === null && d.docNo.startsWith("OB-");

/** Take money beyond what is owed as the customer's advance. */
export async function takeAdvance(
  tx: Tx,
  me: Actor,
  input: { clientId: number; paidOn: string; amount: number; cashAccountId: number; instrumentRef: string | null },
): Promise<{ docNo: string; amount: number }> {
  assertNotFuture(input.paidOn);
  const p = await partyFact(tx, me.orgId, "client", input.clientId);
  if (!p) throw new ApiError(422, "bad_party", "Client not found");
  // no bill can be made for them, so nothing could ever use it
  if (!p.active) throw new ApiError(422, "inactive", `${p.name} is not active`);
  const cash = (await accountFacts(tx, me.orgId, [input.cashAccountId])).get(input.cashAccountId);
  if (!cash || !cash.active || !cash.isCash) throw new ApiError(422, "bad_cash", "Pick a cash or bank account");
  const amount = r2(input.amount);
  const docNo = await nextDocNo(tx, me.orgId, "ADV", input.paidOn);
  const v = await post(tx, me, {
    type: "receipt",
    date: input.paidOn,
    narration: `Advance from ${p.name} (${docNo}), for their next bills`,
    source: "advance",
    sourceRef: docNo,
    partyName: p.name,
    instrumentRef: input.instrumentRef,
    lines: [{ accountId: cash.id, debit: amount }, { key: "debtors", credit: amount, clientId: p.id }],
  });
  await tx.insert(customerAdvances).values({ orgId: me.orgId, clientId: p.id, docNo, receivedOn: input.paidOn, amount: String(amount), cashAccountId: cash.id, voucherId: v.id, createdBy: me.username });
  return { docNo, amount };
}

/** Use what is left of a customer's advances for their open dues. Returns how much was used. */
export async function applyAdvances(tx: Tx, me: Actor, clientId: number): Promise<number> {
  await lockCustomer(tx, me.orgId, clientId);
  const advances = (await tx.select().from(customerAdvances).where(and(eq(customerAdvances.orgId, me.orgId), eq(customerAdvances.clientId, clientId), isNull(customerAdvances.cancelledAt))).orderBy(asc(customerAdvances.receivedOn), asc(customerAdvances.id)))
    .map((a) => ({ ...a, left: r2(Number(a.amount) - Number(a.used)) }))
    .filter((a) => a.left > 0);
  if (!advances.length) return 0;
  const open = (
    await tx
      .select()
      .from(dues)
      .where(and(eq(dues.orgId, me.orgId), eq(dues.direction, "receive"), eq(dues.clientId, clientId), inArray(dues.status, ["open", "part_paid"])))
      .orderBy(asc(dues.billDate), asc(dues.id))
      // a payment against one of these bills (settleDue locks its row) waits, so what is read here stays true
      .for("update")
  ).sort((a, b) => Number(isOld(b)) - Number(isOld(a)));
  let used = 0;
  for (const d of open) {
    let owed = r2(Number(d.amount) - Number(d.paid));
    for (const a of advances) {
      if (owed <= 0) break;
      const part = Math.min(owed, a.left);
      if (part <= 0) continue;
      // it counts as paid on the bill's day (or when the advance came, if later): an advance is never late
      const paidOn = d.billDate > a.receivedOn ? d.billDate : a.receivedOn;
      await tx.insert(duePayments).values({ dueId: d.id, paidOn, amount: String(part), cashAccountId: a.cashAccountId, voucherId: a.voucherId, advanceId: a.id, createdBy: me.username });
      a.left = r2(a.left - part);
      owed = r2(owed - part);
      used = r2(used + part);
      await tx.update(customerAdvances).set({ used: sql`${customerAdvances.used} + ${String(part)}` }).where(eq(customerAdvances.id, a.id));
    }
    const paid = r2(Number(d.amount) - owed);
    if (paid !== Number(d.paid))
      await tx.update(dues).set({ paid: String(paid), status: paid >= Number(d.amount) ? "settled" : "part_paid", updatedBy: me.username, updatedAt: sql`now()` }).where(eq(dues.id, d.id));
  }
  return used;
}

/**
 * A due that is being cancelled gives back what it took from advances (only what came from an
 * advance: money paid against the bill itself still blocks the cancel). Returns the amount given back.
 */
export async function releaseAdvances(tx: Tx, me: Actor, dueId: number): Promise<number> {
  // the due first, so two releases of it can't both give the same money back
  await tx.select({ id: dues.id }).from(dues).where(and(eq(dues.id, dueId), eq(dues.orgId, me.orgId))).for("update");
  const live = and(eq(duePayments.dueId, dueId), isNotNull(duePayments.advanceId), isNull(duePayments.releasedAt));
  const rows = await tx.select().from(duePayments).where(live);
  if (!rows.length) return 0;
  let back = 0;
  for (const r of rows) {
    await tx.update(customerAdvances).set({ used: sql`${customerAdvances.used} - ${r.amount}` }).where(eq(customerAdvances.id, r.advanceId!));
    back = r2(back + Number(r.amount));
  }
  // kept in the database, marked released (a record for checking the books); the app ignores it
  await tx.update(duePayments).set({ releasedAt: sql`now()` }).where(live);
  const [d] = await tx.select().from(dues).where(and(eq(dues.id, dueId), eq(dues.orgId, me.orgId))).for("update");
  const paid = r2(Number(d.paid) - back);
  await tx.update(dues).set({ paid: String(paid), status: paid <= 0 ? "open" : "part_paid", updatedBy: me.username, updatedAt: sql`now()` }).where(eq(dues.id, dueId));
  return back;
}

/** What is left of each customer's advances. */
export async function advancesLeft(db: Executor, orgId: number, clientIds?: number[]): Promise<Map<number, number>> {
  if (clientIds?.length === 0) return new Map();
  const rows = await db
    .select({ clientId: customerAdvances.clientId, left: sql<string>`sum(${customerAdvances.amount} - ${customerAdvances.used})` })
    .from(customerAdvances)
    .where(and(eq(customerAdvances.orgId, orgId), isNull(customerAdvances.cancelledAt), clientIds ? inArray(customerAdvances.clientId, clientIds) : undefined))
    .groupBy(customerAdvances.clientId);
  return new Map(rows.map((r) => [r.clientId, r2(Number(r.left))]).filter(([, v]) => (v as number) > 0) as [number, number][]);
}

/** Advances that came in (money received): between two days, and/or from one customer. */
export async function advancesReceived(
  db: Executor,
  orgId: number,
  o: { from?: string; to?: string; clientId?: number },
): Promise<{ id: number; clientId: number; docNo: string; receivedOn: string; amount: number; used: number; voucherId: number }[]> {
  const rows = await db
    .select()
    .from(customerAdvances)
    .where(
      and(
        eq(customerAdvances.orgId, orgId),
        isNull(customerAdvances.cancelledAt),
        o.from ? gte(customerAdvances.receivedOn, o.from) : undefined,
        o.to ? lte(customerAdvances.receivedOn, o.to) : undefined,
        o.clientId ? eq(customerAdvances.clientId, o.clientId) : undefined,
      ),
    )
    .orderBy(asc(customerAdvances.receivedOn), asc(customerAdvances.id));
  return rows.map((r) => ({ id: r.id, clientId: r.clientId, docNo: r.docNo, receivedOn: r.receivedOn, amount: Number(r.amount), used: Number(r.used), voucherId: r.voucherId }));
}

/**
 * Undo an advance typed by mistake (₹5,000 for ₹500): its receipt is reversed, as if the money
 * never came. Only while no bill has used it; once one has, that bill would have to be cancelled first.
 */
export async function undoAdvance(tx: Tx, me: Actor, id: number, reason: string): Promise<{ docNo: string; amount: number }> {
  const [a] = await tx.select().from(customerAdvances).where(and(eq(customerAdvances.id, id), eq(customerAdvances.orgId, me.orgId)));
  if (!a) throw new ApiError(404, "not_found", "Advance not found");
  await lockCustomer(tx, me.orgId, a.clientId);
  const [now] = await tx.select().from(customerAdvances).where(eq(customerAdvances.id, id));
  if (now.cancelledAt) return { docNo: now.docNo, amount: Number(now.amount) };
  if (Number(now.used) > 0) throw new ApiError(409, "used", "A bill has already used part of this advance. Cancel that bill first.");
  await reverse(tx, me, now.voucherId, `${now.docNo} undone: ${reason}`);
  await tx.update(customerAdvances).set({ cancelledAt: sql`now()`, cancelledBy: me.username }).where(eq(customerAdvances.id, id));
  return { docNo: now.docNo, amount: Number(now.amount) };
}
