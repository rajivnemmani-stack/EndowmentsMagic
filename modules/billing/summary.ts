import "server-only";
import { balancesByCode, listAccounts } from "@/modules/finance";
import { advancesReceived, listDues } from "@/modules/payments";
import { billLateness } from "@/modules/payments/client";
import { getDb } from "@/modules/platform";
import { r2 } from "@/modules/platform/client";
import { listBills } from "./bills";
import type { TradeSummaryDTO } from "./types";

/**
 * The trader's numbers for a period, from the books (so they always agree with the reports):
 *   sales, cost of the goods sold, other expenses, profit; money received; what customers owe.
 */
export async function tradeSummary(orgId: number, from: string, to: string, today: string): Promise<TradeSummaryDTO> {
  const db = await getDb();
  const [accounts, period, upToNow, dues, bills, advances] = await Promise.all([
    listAccounts(orgId),
    balancesByCode([orgId], from, to),
    balancesByCode([orgId], null, today),
    listDues(orgId, "receive"),
    listBills(orgId, { from, to }),
    advancesReceived(db, orgId, { from, to }),
  ]);
  const bal = (m: Map<string, Map<number, number>>, code: string) => m.get(code)?.get(orgId) ?? 0;
  let income = 0;
  let cogs = 0;
  let expenses = 0;
  for (const a of accounts) {
    const v = bal(period, a.code);
    if (a.type === "income") income += -v;
    else if (a.type === "expense") {
      if (a.systemKey === "cogs") cogs += v;
      else expenses += v;
    }
  }
  const open = dues.filter((d) => d.balance > 0 && d.status !== "cancelled" && d.status !== "settled");
  // money that came in: payments, and advances when they came (a bill using an advance is not new money)
  const received =
    dues.flatMap((d) => d.payments).filter((p) => !p.fromAdvance && p.paidOn >= from && p.paidOn <= to).reduce((s, p) => s + p.amount, 0) + advances.reduce((s, a) => s + a.amount, 0);
  const owing = new Map<number, { name: string; balance: number; overdue: number; promisedOn: string | null }>();
  for (const d of open) {
    const e = owing.get(d.partyId) ?? { name: d.partyName, balance: 0, overdue: 0, promisedOn: null };
    e.balance += d.balance;
    if (billLateness(d, today) !== "on_time") e.overdue += d.balance;
    if (d.promisedOn && (!e.promisedOn || d.promisedOn < e.promisedOn)) e.promisedOn = d.promisedOn;
    owing.set(d.partyId, e);
  }
  const posted = bills.filter((b) => b.status === "posted");
  return {
    from,
    to,
    sales: r2(income),
    costOfGoods: r2(cogs),
    grossProfit: r2(income - cogs),
    expenses: r2(expenses),
    profit: r2(income - cogs - expenses),
    received: r2(received),
    billCount: posted.length,
    toReceive: r2(open.reduce((s, d) => s + d.balance, 0)),
    overdue: r2(open.filter((d) => billLateness(d, today) !== "on_time").reduce((s, d) => s + d.balance, 0)),
    stockValue: r2(bal(upToNow, "1203")),
    customers: [...owing.entries()].map(([clientId, e]) => ({ clientId, name: e.name, balance: r2(e.balance), overdue: r2(e.overdue), promisedOn: e.promisedOn })).sort((a, b) => b.balance - a.balance),
  };
}
