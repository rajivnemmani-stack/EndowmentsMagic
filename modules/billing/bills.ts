import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { itemFacts } from "@/modules/catalog";
import { publish } from "@/modules/events";
import { businessKind, type Actor } from "@/modules/identity";
import { putBack, stockOut } from "@/modules/inventory";
import { clientsById, lockClient } from "@/modules/parties";
import { advancesLeft, advancesReceived, cancelDue, dueForBill, isOldBalance, listDues, releaseAdvances, trackReceivable, applyAdvances } from "@/modules/payments";
import { ApiError, assertNotFuture, day, type Executor, getDb, nextDocNo, optionalText, stockQty, type Tx } from "@/modules/platform";
import { addDays, q3, r2, todayIST } from "@/modules/platform/client";
import { pricesFor } from "@/modules/pricing";
import { billLines, bills } from "./schema";
import { billLine } from "./text";
import type { BillDTO, CustomerStatementDTO } from "./types";

/**
 * Customer bills. Posting one, in a single transaction:
 *   stock out (FEFO, at batch cost)  → cost of goods sold (inventory event → books)
 *   the sale                         → customer owes, sales up (billing event → books)
 *   money to receive                 → a due in payments, with the customer's credit days
 * Rates default to the customer's group price on the bill date (else the standard price).
 */

export const BillInput = z.object({
  clientId: z.number().int().positive(),
  billDate: day,
  /** blank = bill date + the customer's credit days */
  dueDate: day.nullish(),
  lines: z
    .array(
      z.object({
        itemId: z.number().int().positive(),
        qty: stockQty,
        /** blank = the customer's price */
        rate: z.number().min(0).max(10_000_000).nullish(),
      }),
    )
    .min(1, "Add at least one item")
    .max(200),
  notes: optionalText(300),
  /**
   * Save even if the stock in the app is less (a shop that doesn't always know its stock): the bill
   * goes through and stock shows below zero until what was bought is entered. Trading businesses only.
   */
  allowShort: z.boolean().optional(),
});

export const CancelBillInput = z.object({ reason: z.string().trim().min(3, "Say why it is cancelled").max(300) });

/** The rates a customer pays on a date (their group's prices, else standard). */
export async function ratesForClient(db: Executor, orgId: number, clientId: number, date: string): Promise<Record<number, number>> {
  const c = (await clientsById(db, orgId, [clientId])).get(clientId);
  if (!c) throw new ApiError(404, "not_found", "Customer not found");
  return pricesFor(db, orgId, date, c.groupId);
}

export async function createBill(
  tx: Tx,
  me: Actor,
  input: z.infer<typeof BillInput>,
  source: "app" | "whatsapp" = "app",
): Promise<{ id: number; docNo: string; total: number; short: { itemId: number; name: string; unit: string; had: number; wanted: number }[]; /** paid from their advance */ fromAdvance: number }> {
  assertNotFuture(input.billDate);
  const client = (await clientsById(tx, me.orgId, [input.clientId])).get(input.clientId);
  if (!client) throw new ApiError(404, "not_found", "Customer not found");
  if (!client.active) throw new ApiError(422, "inactive", `${client.name} is not active`);
  // the customer first, then the stock: every path that touches a customer's money locks in this order
  await lockClient(tx, me.orgId, client.id);
  const ids = input.lines.map((l) => l.itemId);
  if (new Set(ids).size !== ids.length) throw new ApiError(422, "duplicate", "An item appears twice on the bill");
  const facts = new Map((await itemFacts(tx, me.orgId, { ids })).map((f) => [f.id, f]));
  for (const id of ids) {
    const f = facts.get(id);
    if (!f || f.type !== "finished_good") throw new ApiError(422, "bad_item", "Only products (finished goods) can be billed");
    if (!f.active) throw new ApiError(422, "inactive", `${f.name} is inactive`);
  }
  const prices = await pricesFor(tx, me.orgId, input.billDate, client.groupId);
  const lines = input.lines.map((l) => {
    const f = facts.get(l.itemId)!;
    const rate = l.rate ?? prices[l.itemId];
    if (rate === undefined) throw new ApiError(422, "no_price", `No price for ${f.name}: enter a rate`);
    return { itemId: l.itemId, qty: q3(l.qty), rate: r2(rate), listRate: prices[l.itemId] ?? null, name: f.name, unit: f.unit };
  });
  const total = r2(lines.reduce((s, l) => s + l.qty * l.rate, 0));
  if (total <= 0) throw new ApiError(422, "zero", "The bill total must be more than 0");
  const dueDate = input.dueDate ?? addDays(input.billDate, client.creditDays);
  if (dueDate < input.billDate) throw new ApiError(422, "bad_dates", "The due date can't be before the bill date");

  const docNo = await nextDocNo(tx, me.orgId, "INV", input.billDate);
  const [bill] = await tx
    .insert(bills)
    .values({ orgId: me.orgId, docNo, clientId: client.id, billDate: input.billDate, dueDate, total: String(total), notes: input.notes, source, createdBy: me.username })
    .returning({ id: bills.id });
  await tx.insert(billLines).values(lines.map((l) => ({ billId: bill.id, itemId: l.itemId, qty: String(l.qty), rate: String(l.rate), listRate: l.listRate === null ? null : String(l.listRate) })));
  const { short } = await stockOut(tx, me, {
    lines: lines.map((l) => ({ itemId: l.itemId, qty: l.qty })),
    date: input.billDate,
    doc: docNo,
    note: `Bill to ${client.name}`,
    shortageHint: "bill",
    reason: "sale",
    allowShort: input.allowShort === true && businessKind(me.tenant.modules) === "trade",
  });
  await publish(tx, me, { type: "billing.bill_posted", date: input.billDate, ref: docNo, clientId: client.id, clientName: client.name, amount: total });
  await trackReceivable(tx, me, {
    clientId: client.id,
    billNo: docNo,
    description: lines.map((l) => billLine(l.name, l.qty, l.unit, l.rate)).join("; "),
    billDate: input.billDate,
    dueDate,
    amount: total,
  });
  // money they paid ahead (an advance) pays this bill first
  await applyAdvances(tx, me, client.id);
  // a new bill is paid only from their advance so far
  const fromAdvance = (await dueForBill(tx, me.orgId, docNo))?.paid ?? 0;
  return { id: bill.id, docNo, total, short, fromAdvance };
}

/** Cancel a bill made by mistake: stock back, sale and cost reversed, due cancelled. Not once money was received. */
export async function cancelBill(tx: Tx, me: Actor, id: number, reason: string): Promise<void> {
  await tx.execute(sql`select 1 from ${bills} where ${bills.id} = ${id} for update`);
  const [b] = await tx.select().from(bills).where(and(eq(bills.id, id), eq(bills.orgId, me.orgId)));
  if (!b) throw new ApiError(404, "not_found", "Bill not found");
  if (b.status === "cancelled") return;
  // the customer before the stock, as a new bill does (else the two can deadlock)
  await lockClient(tx, me.orgId, b.clientId);
  const due = await dueForBill(tx, me.orgId, b.docNo);
  // what their advance paid goes back to the advance; money paid for this bill itself blocks the cancel
  const back = due ? await releaseAdvances(tx, me, due.id) : 0;
  if (due && r2(due.paid - back) > 0) throw new ApiError(409, "has_payments", "Money was already received against this bill, so it can't be cancelled");
  await putBack(tx, me, { doc: b.docNo, attempt: 1, date: todayIST(), note: `Bill ${b.docNo} cancelled`, reason: "sale" });
  await publish(tx, me, { type: "billing.bill_cancelled", ref: b.docNo });
  if (due) await cancelDue(tx, me, due.id, reason, { byBill: true });
  await tx.update(bills).set({ status: "cancelled", cancelledBy: me.username, cancelledAt: sql`now()`, cancelReason: reason }).where(eq(bills.id, id));
  if (back > 0) await applyAdvances(tx, me, b.clientId);
}

/** Bills, newest first, with lines, customer and what is still owed on each. */
export async function listBills(orgId: number, f: { clientId?: number; from?: string; to?: string; id?: number; limit?: number } = {}): Promise<BillDTO[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(bills)
    .where(
      and(
        eq(bills.orgId, orgId),
        f.id ? eq(bills.id, f.id) : undefined,
        f.clientId ? eq(bills.clientId, f.clientId) : undefined,
        f.from ? gte(bills.billDate, f.from) : undefined,
        f.to ? lte(bills.billDate, f.to) : undefined,
      ),
    )
    .orderBy(desc(bills.billDate), desc(bills.id))
    .limit(f.limit ?? 500);
  if (!rows.length) return [];
  const lines = await db.select().from(billLines).where(inArray(billLines.billId, rows.map((r) => r.id))).orderBy(asc(billLines.id));
  const [clients, facts, dues] = await Promise.all([
    clientsById(db, orgId, rows.map((r) => r.clientId)),
    itemFacts(db, orgId, { ids: [...new Set(lines.map((l) => l.itemId))] }),
    listDues(orgId, "receive"),
  ]);
  const item = new Map(facts.map((x) => [x.id, x]));
  const dueOf = new Map(dues.filter((d) => d.billNo).map((d) => [d.billNo!, d]));
  return rows.map((b) => {
    const d = dueOf.get(b.docNo);
    return {
      id: b.id,
      docNo: b.docNo,
      clientId: b.clientId,
      clientName: clients.get(b.clientId)?.name ?? "",
      clientPhone: clients.get(b.clientId)?.phone ?? null,
      billDate: b.billDate,
      dueDate: b.dueDate,
      total: Number(b.total),
      status: b.status,
      notes: b.notes,
      source: b.source,
      received: d?.paid ?? 0,
      fromAdvance: r2((d?.payments ?? []).filter((p) => p.fromAdvance).reduce((s, p) => s + p.amount, 0)),
      balance: b.status === "cancelled" ? 0 : (d?.balance ?? Number(b.total)),
      dueId: d?.id ?? null,
      promisedOn: d?.promisedOn ?? null,
      createdBy: b.createdBy,
      createdAt: b.createdAt.toISOString(),
      cancelledBy: b.cancelledBy,
      cancelReason: b.cancelReason,
      lines: lines
        .filter((l) => l.billId === b.id)
        .map((l) => ({
          itemId: l.itemId,
          name: item.get(l.itemId)?.name ?? "",
          unit: item.get(l.itemId)?.unit ?? "",
          qty: Number(l.qty),
          rate: Number(l.rate),
          listRate: l.listRate === null ? null : Number(l.listRate),
          amount: r2(Number(l.qty) * Number(l.rate)),
        })),
    };
  });
}

export async function getBill(orgId: number, id: number): Promise<BillDTO> {
  const [b] = await listBills(orgId, { id });
  if (!b) throw new ApiError(404, "not_found", "Bill not found");
  return b;
}

/** What one customer has been billed, has paid and still owes (oldest open bill first). */
export async function customerStatement(orgId: number, clientId: number): Promise<CustomerStatementDTO> {
  const db = await getDb();
  const c = (await clientsById(db, orgId, [clientId])).get(clientId);
  if (!c) throw new ApiError(404, "not_found", "Customer not found");
  const dues = (await listDues(orgId, "receive")).filter((d) => d.partyId === clientId && d.status !== "cancelled");
  // in the order money is applied: what was owed before the app first, then bills from the oldest
  const open = dues
    .filter((d) => d.balance > 0)
    .sort((a, b) => Number(isOldBalance(b)) - Number(isOldBalance(a)) || (a.billDate < b.billDate ? -1 : a.billDate > b.billDate ? 1 : a.id - b.id));
  const advance = (await advancesLeft(db, orgId, [clientId])).get(clientId) ?? 0;
  const fromAdvances = dues.reduce((s, d) => s + d.payments.filter((p) => p.fromAdvance).reduce((t, p) => t + p.amount, 0), 0);
  const advances = await advancesReceived(db, orgId, { clientId });
  const advPaid = (d: (typeof dues)[number]) => r2(d.payments.filter((p) => p.fromAdvance).reduce((t, p) => t + p.amount, 0));
  return {
    client: { id: c.id, name: c.name, phone: c.phone, groupId: c.groupId, isReseller: c.isReseller, creditDays: c.creditDays },
    // bills made in the app; an old balance was never billed here
    billed: r2(dues.filter((d) => !isOldBalance(d)).reduce((s, d) => s + d.amount, 0)),
    // money they gave: payments, and advances (whether used by a bill yet or not), each counted once
    received: r2(dues.reduce((s, d) => s + d.paid, 0) - fromAdvances + advances.reduce((s, a) => s + a.amount, 0)),
    // owed, less what they paid ahead (one of the two is always zero: an advance pays open bills at once)
    balance: r2(open.reduce((s, d) => s + d.balance, 0) - advance),
    advance,
    open: open.map((d) => ({ dueId: d.id, billNo: d.billNo ?? d.docNo, old: isOldBalance(d), billDate: d.billDate, dueDate: d.dueDate, amount: d.amount, paid: d.paid, fromAdvance: advPaid(d), balance: d.balance, promisedOn: d.promisedOn, description: d.description })),
    // old balances their advance paid in full: still undoable if typed by mistake (the advance comes back)
    oldPaidAhead: dues
      .filter((d) => isOldBalance(d) && d.status === "settled" && d.paid > 0 && advPaid(d) === d.paid)
      .map((d) => ({ dueId: d.id, billNo: d.docNo, old: true, billDate: d.billDate, dueDate: d.dueDate, amount: d.amount, paid: d.paid, fromAdvance: d.paid, balance: 0, promisedOn: null, description: d.description })),
    // money that came in: payments for bills, and advances (a bill paid from an advance is not new money)
    payments: [
      ...dues.flatMap((d) => d.payments.filter((p) => !p.fromAdvance).map((p) => ({ paidOn: p.paidOn, amount: p.amount, billNo: d.billNo ?? d.docNo, old: isOldBalance(d), voucherNo: p.voucherNo, advance: null }))),
      ...advances.map((a) => ({ paidOn: a.receivedOn, amount: a.amount, billNo: a.docNo, old: false, voucherNo: a.docNo, advance: { id: a.id, undoable: a.used === 0 } })),
    ].sort((a, b) => (a.paidOn < b.paidOn ? 1 : a.paidOn > b.paidOn ? -1 : 0)),
  };
}
