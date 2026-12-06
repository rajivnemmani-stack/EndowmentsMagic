import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Actor } from "@/modules/identity";
import { amount, ApiError, assertNotFuture, day, getDb, nextDocNo, optionalText, type Executor, type Tx } from "@/modules/platform";
import { r2 } from "@/modules/platform/client";
import { partyFact, partyFacts, type PartyKind } from "@/modules/parties";
import { accountFacts, post, reverse, voucherNumbers } from "@/modules/finance";
import { duePayments, dues } from "./schema";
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
  return { id: row.id, docNo };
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

/** Cancel a due recorded by mistake: its entry is reversed. Not once anything was paid against it. */
export async function cancelDue(tx: Tx, me: Actor, dueId: number, reason: string): Promise<void> {
  const d = await loadDue(tx, me.orgId, dueId);
  if (d.status === "cancelled") return;
  if (Number(d.paid) > 0) throw new ApiError(409, "has_payments", "Money was already paid against this due, so it can't be cancelled");
  if (d.voucherId) await reverse(tx, me, d.voucherId, `${d.docNo} cancelled: ${reason}`);
  await tx.update(dues).set({ status: "cancelled", updatedBy: me.username, updatedAt: sql`now()` }).where(eq(dues.id, dueId));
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
  const pays = ids.length ? await db.select().from(duePayments).where(inArray(duePayments.dueId, ids)).orderBy(asc(duePayments.paidOn), asc(duePayments.id)) : [];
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
    accountName: d.accountId ? (accts.get(d.accountId)?.name ?? null) : null,
    voucherNo: d.voucherId ? (vnos.get(d.voucherId) ?? null) : null,
    createdBy: d.createdBy,
    createdAt: d.createdAt.toISOString(),
    updatedBy: d.updatedBy,
    updatedAt: d.updatedAt.toISOString(),
    payments: pays
      .filter((p) => p.dueId === d.id)
      .map((p) => ({ id: p.id, paidOn: p.paidOn, amount: Number(p.amount), cashAccount: accts.get(p.cashAccountId)?.name ?? "", voucherNo: vnos.get(p.voucherId) ?? "", instrumentRef: p.instrumentRef, createdBy: p.createdBy })),
  }));
}

/** One due (for approval requests and the detail view). */
export async function getDue(orgId: number, id: number): Promise<DueDTO> {
  const [d] = await listDues(orgId, "all", { id });
  if (!d) throw new ApiError(404, "not_found", "Due not found");
  return d;
}
