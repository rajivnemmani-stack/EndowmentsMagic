import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Actor } from "@/modules/identity";
import { amount, ApiError, assertNotFuture, day, getDb, nextDocNo, optionalText, type Executor, type Tx } from "@/modules/platform";
import { addDays, r2 } from "@/modules/platform/client";
import { clientsById, partyFact, partyFacts, type PartyKind } from "@/modules/parties";
import { accountFacts, post, reverse, voucherNumbers } from "@/modules/finance";
import { creditScore, type CreditScore } from "./credit";
import { advancesLeft, applyAdvances, lockCustomer, releaseAdvances, takeAdvance } from "./advances";
import { duePayments, duePromises, dues } from "./schema";
import type { DueDTO, DueDirection, DueStatus } from "./types";

/**
 * Payment dues — to pay (vendors) and to receive (clients).
 *
 *  Record a due     to pay:     Dr expense (what it was for)  Cr Sundry creditors (vendor)
 *                   to receive: Dr Sundry debtors (client)    Cr income
 *                   A vendor bill for goods already received is in the books from the
 *                   goods receipt, so it is tracked without a second entry (no account).
 *  Pay / receive    to pay:     Dr Sundry creditors (vendor)  Cr cash / bank
 *                   to receive: Dr cash / bank                Cr Sundry debtors (client)
 *  Cancel           reverses the recording entry (only while nothing has been paid).
 */

export const DueInput = z
  .object({
    direction: z.enum(["pay", "receive"]),
    partyId: z.number().int().positive(),
    billNo: optionalText(60),
    description: z.string().trim().min(1, "Say what it is for").max(300),
    billDate: day,
    dueDate: day,
    amount,
    /** null (to pay only) = goods-receipt bill, already in the books */
    accountId: z.number().int().positive().nullable(),
  })
  .refine((d) => d.dueDate >= d.billDate, { message: "The due date can't be before the bill date", path: ["dueDate"] })
  .refine((d) => d.direction === "pay" || d.accountId !== null, { message: "Pick the income it is for", path: ["accountId"] });

export const SettleInput = z.object({
  paidOn: day,
  amount,
  cashAccountId: z.number().int().positive(),
  instrumentRef: optionalText(60),
});

/** An old balance (entered as owed before the app), not a bill. */
export const isOldBalance = (d: { docNo: string; billNo: string | null }) => d.billNo === null && d.docNo.startsWith("OB-");

const PREFIX: Record<DueDirection, string> = { pay: "DP", receive: "DR" };
const statusFor = (amt: number, paid: number): DueStatus => (paid <= 0 ? "open" : paid >= amt ? "settled" : "part_paid");

const KIND: Record<DueDirection, PartyKind> = { pay: "supplier", receive: "client" };

async function party(db: Executor, orgId: number, direction: DueDirection, id: number) {
  const p = await partyFact(db, orgId, KIND[direction], id);
  if (!p) throw new ApiError(422, "bad_party", direction === "pay" ? "Vendor not found" : "Client not found");
  return p;
}

async function account(db: Executor, orgId: number, id: number) {
  const a = (await accountFacts(db, orgId, [id])).get(id);
  if (!a || !a.active) throw new ApiError(422, "bad_account", "Pick an account that is in use");
  return a;
}

async function loadDue(db: Executor, orgId: number, id: number) {
  const [d] = await db.select().from(dues).where(and(eq(dues.id, id), eq(dues.orgId, orgId)));
  if (!d) throw new ApiError(404, "not_found", "Due not found");
  return d;
}

/** Record a bill to pay or to receive; it goes into the books on its bill date. */
export async function createDue(tx: Tx, me: Actor, input: z.infer<typeof DueInput>): Promise<{ id: number; docNo: string }> {
  assertNotFuture(input.billDate);
  const p = await party(tx, me.orgId, input.direction, input.partyId);
  if (!p.active) throw new ApiError(422, "inactive_party", `${p.name} is not active`);
  // customer first, before any row that points at them (else two at once can deadlock)
  if (input.direction === "receive") await lockCustomer(tx, me.orgId, p.id);
  const docNo = await nextDocNo(tx, me.orgId, PREFIX[input.direction], input.billDate);
  let voucherId: number | null = null;
  if (input.accountId) {
    const a = await account(tx, me.orgId, input.accountId);
    if (a.isCash || a.systemKey === "creditors" || a.systemKey === "debtors") throw new ApiError(422, "bad_account", "Pick what it is for (an expense or income), not cash, bank or a party account");
    const narration = `${input.description}${input.billNo ? ` (bill ${input.billNo})` : ""} — due ${input.dueDate}`;
    const lines =
      input.direction === "pay"
        ? [{ accountId: a.id, debit: input.amount }, { key: "creditors", credit: input.amount, supplierId: p.id }]
        : [{ key: "debtors", debit: input.amount, clientId: p.id }, { accountId: a.id, credit: input.amount }];
    voucherId = (await post(tx, me, { type: "journal", date: input.billDate, narration, source: "due", sourceRef: docNo, partyName: p.name, lines })).id;
  } else if (input.direction === "receive") throw new ApiError(422, "bad_account", "Pick the income it is for");
  const [row] = await tx
    .insert(dues)
    .values({
      orgId: me.orgId,
      direction: input.direction,
      docNo,
      supplierId: input.direction === "pay" ? p.id : null,
      clientId: input.direction === "receive" ? p.id : null,
      billNo: input.billNo,
      description: input.description,
      billDate: input.billDate,
      dueDate: input.dueDate,
      amount: String(r2(input.amount)),
      accountId: input.accountId,
      voucherId,
      createdBy: me.username,
      updatedBy: me.username,
    })
    .returning({ id: dues.id });
  // money the customer paid ahead pays it
  if (input.direction === "receive") await applyAdvances(tx, me, p.id);
  return { id: row.id, docNo };
}

/**
 * A customer bill made elsewhere (billing) becomes money to receive. The bill already put it in
 * the books (Dr customer, Cr sales), so no second entry; settling it works like any due.
 */
export async function trackReceivable(
  tx: Tx,
  me: Actor,
  input: { clientId: number; billNo: string; description: string; billDate: string; dueDate: string; amount: number },
): Promise<{ id: number; docNo: string }> {
  if (input.dueDate < input.billDate) throw new ApiError(422, "bad_dates", "The due date can't be before the bill date");
  await party(tx, me.orgId, "receive", input.clientId);
  const docNo = await nextDocNo(tx, me.orgId, PREFIX.receive, input.billDate);
  const [row] = await tx
    .insert(dues)
    .values({
      orgId: me.orgId,
      direction: "receive",
      docNo,
      clientId: input.clientId,
      billNo: input.billNo,
      description: input.description,
      billDate: input.billDate,
      dueDate: input.dueDate,
      amount: String(r2(input.amount)),
      sourceRef: input.billNo,
      createdBy: me.username,
      updatedBy: me.username,
    })
    .returning({ id: dues.id });
  return { id: row.id, docNo };
}

export const OldBalanceInput = z.object({
  /** the day it was owed by (usually the last order before the app) */
  asOn: day,
  amount,
  note: optionalText(200),
});

/**
 * What a customer already owed before the business used the app ("old 320"): owed from that day,
 * paid off first (it is the oldest), and reminded like any bill. It was earned before, so it is
 * not a sale now:  Dr customer  Cr Opening balance difference. Undone by cancelling the due.
 * It is due like a bill of that day (the customer's credit days), and it never counts towards the
 * customer's grade: how they paid before the app is not known.
 */
export async function recordOldBalance(tx: Tx, me: Actor, clientId: number, input: z.infer<typeof OldBalanceInput>): Promise<{ id: number; docNo: string }> {
  assertNotFuture(input.asOn);
  const p = await party(tx, me.orgId, "receive", clientId);
  if (!p.active) throw new ApiError(422, "inactive_party", `${p.name} is not active`);
  await lockCustomer(tx, me.orgId, clientId);
  const creditDays = (await clientsById(tx, me.orgId, [clientId])).get(clientId)?.creditDays ?? 0;
  const amt = r2(input.amount);
  const docNo = await nextDocNo(tx, me.orgId, "OB", input.asOn);
  const description = input.note ? `Old balance: ${input.note}` : "Old balance";
  const voucherId = (
    await post(tx, me, {
      type: "journal",
      date: input.asOn,
      narration: `${description}, owed by ${p.name} before the app`,
      source: "due",
      sourceRef: docNo,
      partyName: p.name,
      lines: [{ key: "debtors", debit: amt, clientId: p.id }, { key: "opening_diff", credit: amt }],
    })
  ).id;
  const [row] = await tx
    .insert(dues)
    .values({ orgId: me.orgId, direction: "receive", docNo, clientId: p.id, billNo: null, description, billDate: input.asOn, dueDate: addDays(input.asOn, creditDays), amount: String(amt), accountId: null, voucherId, createdBy: me.username, updatedBy: me.username })
    .returning({ id: dues.id });
  await applyAdvances(tx, me, p.id);
  return { id: row.id, docNo };
}

/** The due of a customer bill (by the bill's number). */
export async function dueForBill(db: Executor, orgId: number, billNo: string): Promise<{ id: number; status: DueStatus; paid: number } | null> {
  const [d] = await db.select().from(dues).where(and(eq(dues.orgId, orgId), eq(dues.sourceRef, billNo)));
  return d ? { id: d.id, status: d.status, paid: Number(d.paid) } : null;
}

/** Pay (or receive) part or all of what is left. */
export async function settleDue(tx: Tx, me: Actor, dueId: number, input: z.infer<typeof SettleInput>): Promise<{ voucherNo: string; status: DueStatus }> {
  // lock the due: two people paying the same bill at once can't both go through
  await tx.execute(sql`select 1 from ${dues} where ${dues.id} = ${dueId} for update`);
  const d = await loadDue(tx, me.orgId, dueId);
  if (d.status === "cancelled" || d.status === "settled") throw new ApiError(409, "closed", "This due is already closed");
  assertNotFuture(input.paidOn);
  if (input.paidOn < d.billDate) throw new ApiError(422, "before_bill", "The payment date can't be before the bill date");
  const balance = r2(Number(d.amount) - Number(d.paid));
  const amt = r2(input.amount);
  if (amt > balance) throw new ApiError(422, "too_much", `Only ₹${balance} is left on this due`);
  const cash = await account(tx, me.orgId, input.cashAccountId);
  if (!cash.isCash) throw new ApiError(422, "bad_cash", "Pick a cash or bank account");
  const p = await party(tx, me.orgId, d.direction, (d.supplierId ?? d.clientId)!);
  const narration = `${d.direction === "pay" ? "Paid" : "Received"} against ${d.docNo}${d.billNo ? ` (bill ${d.billNo})` : ""}: ${d.description}`;
  const v =
    d.direction === "pay"
      ? await post(tx, me, { type: "payment", date: input.paidOn, narration, source: "due", sourceRef: d.docNo, partyName: p.name, instrumentRef: input.instrumentRef, lines: [{ key: "creditors", debit: amt, supplierId: p.id }, { accountId: cash.id, credit: amt }] })
      : await post(tx, me, { type: "receipt", date: input.paidOn, narration, source: "due", sourceRef: d.docNo, partyName: p.name, instrumentRef: input.instrumentRef, lines: [{ accountId: cash.id, debit: amt }, { key: "debtors", credit: amt, clientId: p.id }] });
  await tx.insert(duePayments).values({ dueId, paidOn: input.paidOn, amount: String(amt), cashAccountId: cash.id, voucherId: v.id, instrumentRef: input.instrumentRef, createdBy: me.username });
  const paid = r2(Number(d.paid) + amt);
  const status = statusFor(Number(d.amount), paid);
  await tx.update(dues).set({ paid: String(paid), status, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(dues.id, dueId));
  return { voucherNo: v.voucherNo, status };
}

export const CustomerPaymentInput = z.object({
  clientId: z.number().int().positive(),
  paidOn: day,
  amount,
  cashAccountId: z.number().int().positive(),
  instrumentRef: optionalText(60),
  /** the bills this pays, in this order; none = oldest bill first */
  dueIds: z.array(z.number().int().positive()).max(200).nullish(),
  /** the balance the screen (or WhatsApp draft) showed: what they owe less what they paid ahead
   *  (below zero when ahead). If it changed and the money would now be (more) advance, it was probably
   *  entered already elsewhere, so it is refused instead of counted twice. */
  balanceWas: z.number().nullish(),
});

export type CustomerPaymentResult = { applied: { dueId: number; docNo: string; old: boolean; amount: number }[]; advance: { docNo: string; amount: number } | null };

/**
 * Money from a customer that may cover several bills: applied to the named bills, or else to the
 * oldest open bills first (a bill they promised for later is still paid in date order). Each part
 * is an ordinary receipt against its bill. More than they owe (bills not named) is kept as their
 * advance, for their next bills.
 */
export async function receiveFromCustomer(tx: Tx, me: Actor, input: z.infer<typeof CustomerPaymentInput>): Promise<CustomerPaymentResult> {
  assertNotFuture(input.paidOn);
  await lockCustomer(tx, me.orgId, input.clientId);
  const open = await tx
    .select()
    .from(dues)
    .where(and(eq(dues.orgId, me.orgId), eq(dues.direction, "receive"), eq(dues.clientId, input.clientId), inArray(dues.status, ["open", "part_paid"])))
    .orderBy(asc(dues.billDate), asc(dues.id));
  // what was owed before the app goes first, then the bills from the oldest
  open.sort((a, b) => Number(isOldBalance(b)) - Number(isOldBalance(a)));
  const order = input.dueIds?.length ? input.dueIds.map((id) => open.find((d) => d.id === id) ?? null) : open;
  if (order.some((d) => d === null)) throw new ApiError(422, "bad_due", "One of the bills is not open for this customer");
  const owed = r2(order.reduce((s, d) => s + Number(d!.amount) - Number(d!.paid), 0));
  if (input.dueIds?.length && input.amount > owed + 0.001) throw new ApiError(422, "too_much", `The customer owes only ₹${owed} on those bills`);
  // without what the screen showed (an older app, another caller), more than they owe is refused as before
  if (input.balanceWas == null && input.amount > owed + 0.001) throw new ApiError(422, "too_much", `The customer owes only ₹${owed}`);
  if (input.balanceWas != null && !input.dueIds?.length && input.amount > owed + 0.001) {
    const balance = r2(owed - ((await advancesLeft(tx, me.orgId, [input.clientId])).get(input.clientId) ?? 0));
    if (Math.abs(balance - input.balanceWas) > 0.001)
      throw new ApiError(409, "owed_changed", `Their balance changed just now: it is ₹${balance}, not ₹${r2(input.balanceWas)}. Was this money already entered? Check and enter it again.`);
  }
  let left = r2(input.amount);
  const applied: { dueId: number; docNo: string; old: boolean; amount: number }[] = [];
  for (const d of order) {
    if (left <= 0) break;
    const part = Math.min(left, r2(Number(d!.amount) - Number(d!.paid)));
    if (part <= 0) continue;
    await settleDue(tx, me, d!.id, { paidOn: input.paidOn, amount: part, cashAccountId: input.cashAccountId, instrumentRef: input.instrumentRef });
    applied.push({ dueId: d!.id, docNo: d!.billNo ?? d!.docNo, old: isOldBalance(d!), amount: part });
    left = r2(left - part);
  }
  const advance = left > 0 ? await takeAdvance(tx, me, { clientId: input.clientId, paidOn: input.paidOn, amount: left, cashAccountId: input.cashAccountId, instrumentRef: input.instrumentRef }) : null;
  return { applied, advance };
}

/**
 * The customer said when they will pay (to the owner, in the app, or on WhatsApp): no reminders
 * for these bills before that day, a reminder on the day, then every few days. Kept in the
 * promise history for the customer's reliability score. null clears the promise.
 */
export async function setPromise(
  db: Executor,
  orgId: number,
  clientId: number,
  promisedOn: string | null,
  o: { source: "owner" | "customer" | "app"; by: string; today: string; dueIds?: number[] },
): Promise<{ bills: number; owed: number }> {
  if (promisedOn !== null && promisedOn < o.today) throw new ApiError(422, "past", "The promised day has already gone");
  const rows = await db
    .update(dues)
    .set({ promisedOn, updatedBy: o.by, updatedAt: sql`now()` })
    .where(and(eq(dues.orgId, orgId), eq(dues.direction, "receive"), eq(dues.clientId, clientId), inArray(dues.status, ["open", "part_paid"]), o.dueIds?.length ? inArray(dues.id, o.dueIds) : undefined))
    .returning({ amount: dues.amount, paid: dues.paid });
  const owed = r2(rows.reduce((s, r) => s + Number(r.amount) - Number(r.paid), 0));
  if (promisedOn && rows.length) await db.insert(duePromises).values({ orgId, clientId, promisedOn, madeOn: o.today, owedThen: String(owed), source: o.source, createdBy: o.by });
  return { bills: rows.length, owed };
}

/** Every customer's reliability (see credit.ts), by client id. */
export async function creditScores(orgId: number, today: string): Promise<Map<number, CreditScore>> {
  const db = await getDb();
  const [all, promises] = await Promise.all([listDues(orgId, "receive"), db.select().from(duePromises).where(eq(duePromises.orgId, orgId))]);
  const out = new Map<number, CreditScore>();
  const ids = new Set([...all.map((d) => d.partyId), ...promises.map((p) => p.clientId)]);
  for (const id of ids)
    out.set(
      id,
      creditScore(
        {
          bills: all.filter((d) => d.partyId === id && d.status !== "cancelled" && !isOldBalance(d)).map((d) => ({ billDate: d.billDate, dueDate: d.dueDate, promisedOn: d.promisedOn, amount: d.amount, balance: d.balance, payments: d.payments })),
          promises: promises.filter((p) => p.clientId === id).map((p) => ({ promisedOn: p.promisedOn, madeOn: p.madeOn, owedThen: Number(p.owedThen) })),
        },
        today,
      ),
    );
  return out;
}

/** Note that a reminder went out for these dues. */
export async function markReminded(db: Executor, orgId: number, dueIds: number[]): Promise<void> {
  if (!dueIds.length) return;
  await db
    .update(dues)
    .set({ reminderCount: sql`${dues.reminderCount} + 1`, lastRemindedAt: sql`now()` })
    .where(and(eq(dues.orgId, orgId), inArray(dues.id, dueIds)));
}

/** Cancel a due recorded by mistake: its entry is reversed. Not once anything was paid against it. */
export async function cancelDue(tx: Tx, me: Actor, dueId: number, reason: string, opts: { byBill?: boolean } = {}): Promise<void> {
  // the customer first (as every money path does), then read the due fresh: a payment that
  // landed while we waited must be seen by the check below
  const first = await loadDue(tx, me.orgId, dueId);
  if (first.clientId) await lockCustomer(tx, me.orgId, first.clientId);
  // and the due itself: money received for this one bill locks only the due
  await tx.execute(sql`select 1 from ${dues} where ${dues.id} = ${dueId} for update`);
  const d = await loadDue(tx, me.orgId, dueId);
  if (d.status === "cancelled") return;
  // the bill made the entry and took the stock out, so only cancelling the bill undoes all of it
  if (d.sourceRef && !opts.byBill) throw new ApiError(409, "from_bill", `This is bill ${d.sourceRef}. Cancel the bill instead.`);
  // what an advance paid goes back to the advance; money paid against it still blocks the cancel
  const back = await releaseAdvances(tx, me, dueId);
  if (r2(Number(d.paid) - back) > 0) throw new ApiError(409, "has_payments", "Money was already paid against this due, so it can't be cancelled");
  if (d.voucherId) await reverse(tx, me, d.voucherId, `${d.docNo} cancelled: ${reason}`);
  await tx.update(dues).set({ status: "cancelled", updatedBy: me.username, updatedAt: sql`now()` }).where(eq(dues.id, dueId));
  if (back > 0 && d.clientId) await applyAdvances(tx, me, d.clientId);
}

/** Agree a new due date (e.g. the client asked for more time). */
export async function changeDueDate(me: Actor, dueId: number, dueDate: string): Promise<void> {
  const db = await getDb();
  const d = await loadDue(db, me.orgId, dueId);
  if (d.status === "cancelled" || d.status === "settled") throw new ApiError(409, "closed", "This due is already closed");
  if (dueDate < d.billDate) throw new ApiError(422, "before_bill", "The due date can't be before the bill date");
  await db.update(dues).set({ dueDate, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(dues.id, dueId));
}

/** Dues of one kind (newest bills last-due first), with their payments. */
export async function listDues(orgId: number, direction: DueDirection | "all", o: { id?: number } = {}): Promise<DueDTO[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(dues)
    .where(and(eq(dues.orgId, orgId), direction === "all" ? undefined : eq(dues.direction, direction), o.id ? eq(dues.id, o.id) : undefined))
    .orderBy(asc(dues.dueDate), desc(dues.id));
  const ids = rows.map((d) => d.id);
  const pays = ids.length ? await db.select().from(duePayments).where(and(inArray(duePayments.dueId, ids), isNull(duePayments.releasedAt))).orderBy(asc(duePayments.paidOn), asc(duePayments.id)) : [];
  // names from their owners, all at once
  const [vendors, clients, accts, vnos] = await Promise.all([
    partyFacts(db, orgId, "supplier", rows.flatMap((d) => (d.supplierId ? [d.supplierId] : []))),
    partyFacts(db, orgId, "client", rows.flatMap((d) => (d.clientId ? [d.clientId] : []))),
    accountFacts(db, orgId, [...rows.flatMap((d) => (d.accountId ? [d.accountId] : [])), ...pays.map((p) => p.cashAccountId)]),
    voucherNumbers(db, orgId, [...rows.flatMap((d) => (d.voucherId ? [d.voucherId] : [])), ...pays.map((p) => p.voucherId)]),
  ]);
  const partyOf = (d: (typeof rows)[number]) => (d.supplierId ? vendors.get(d.supplierId) : clients.get(d.clientId!));
  return rows.map((d) => ({
    id: d.id,
    direction: d.direction,
    docNo: d.docNo,
    partyId: (d.supplierId ?? d.clientId)!,
    partyName: partyOf(d)?.name ?? "",
    partyPhone: partyOf(d)?.phone ?? null,
    billNo: d.billNo,
    description: d.description,
    billDate: d.billDate,
    dueDate: d.dueDate,
    amount: Number(d.amount),
    paid: Number(d.paid),
    balance: d.status === "cancelled" ? 0 : r2(Number(d.amount) - Number(d.paid)),
    status: d.status,
    sourceRef: d.sourceRef,
    promisedOn: d.promisedOn,
    reminderCount: d.reminderCount,
    lastRemindedAt: d.lastRemindedAt?.toISOString() ?? null,
    accountName: d.accountId ? (accts.get(d.accountId)?.name ?? null) : null,
    voucherNo: d.voucherId ? (vnos.get(d.voucherId) ?? null) : null,
    createdBy: d.createdBy,
    createdAt: d.createdAt.toISOString(),
    updatedBy: d.updatedBy,
    updatedAt: d.updatedAt.toISOString(),
    payments: pays
      .filter((p) => p.dueId === d.id)
      .map((p) => ({ id: p.id, paidOn: p.paidOn, amount: Number(p.amount), cashAccount: accts.get(p.cashAccountId)?.name ?? "", voucherNo: vnos.get(p.voucherId) ?? "", instrumentRef: p.instrumentRef, createdBy: p.createdBy, fromAdvance: p.advanceId !== null })),
  }));
}

/** One due (for approval requests and the detail view). */
export async function getDue(orgId: number, id: number): Promise<DueDTO> {
  const [d] = await listDues(orgId, "all", { id });
  if (!d) throw new ApiError(404, "not_found", "Due not found");
  return d;
}
