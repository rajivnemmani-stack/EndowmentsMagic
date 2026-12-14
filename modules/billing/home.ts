import "server-only";
import { listItems } from "@/modules/catalog";
import { vendorOutstanding } from "@/modules/finance";
import type { Actor } from "@/modules/identity";
import { stockOverview } from "@/modules/inventory";
import { listClients } from "@/modules/parties";
import { advancesLeft, creditScores, listDues } from "@/modules/payments";
import { getDb } from "@/modules/platform";
import { addDays, q3, r2 } from "@/modules/platform/client";
import { billLateness, type CreditScore } from "@/modules/payments/client";
import { listBills } from "./bills";
import { tradeSummary } from "./summary";
import type { CustomerRowDTO, StockAlertDTO, TradeHomeDTO, TradeSummaryDTO } from "./types";

/** Fewer days of stock than this (at the last 30 days' pace) is "running low". */
const LOW_DAYS = 14;

/** Products about to run out: none left, or less than two weeks at the pace they sold in the last 30 days. */
export async function stockAlerts(me: Actor, today: string): Promise<StockAlertDTO[]> {
  const [products, stock, recent] = await Promise.all([listItems(me.orgId), stockOverview(me, "finished_good"), listBills(me.orgId, { from: addDays(today, -29), to: today })]);
  const sold = new Map<number, number>();
  for (const b of recent) if (b.status === "posted") for (const l of b.lines) sold.set(l.itemId, (sold.get(l.itemId) ?? 0) + l.qty);
  const onHand = new Map(stock.map((s) => [s.itemId, s.onHand]));
  const out: StockAlertDTO[] = [];
  for (const p of products) {
    const left = onHand.get(p.id) ?? 0;
    const perDay = (sold.get(p.id) ?? 0) / 30;
    const daysLeft = perDay > 0 ? Math.floor(left / perDay) : null;
    if (left <= 0 || (daysLeft !== null && daysLeft < LOW_DAYS))
      out.push({ itemId: p.id, name: p.name, unit: p.unit, onHand: q3(left), soldLast30: q3(sold.get(p.id) ?? 0), daysLeft: left <= 0 ? 0 : daysLeft });
  }
  return out.sort((a, b) => (a.daysLeft ?? 999) - (b.daysLeft ?? 999) || a.name.localeCompare(b.name));
}

/** The owner's first screen: today and this month, what is running out, who owes. */
export async function tradeHome(me: Actor, today: string): Promise<TradeHomeDTO> {
  const monthStart = `${today.slice(0, 8)}01`;
  const [day, month, lowStock] = await Promise.all([tradeSummary(me.orgId, today, today, today), tradeSummary(me.orgId, monthStart, today, today), stockAlerts(me, today)]);
  // what the goods cost and the profit are the owner's business: shown only to those who see reports
  const seesProfit = me.permissions.has("reports.view");
  const shown = (s: TradeSummaryDTO): TradeSummaryDTO => (seesProfit ? s : { ...s, costOfGoods: 0, grossProfit: 0, expenses: 0, profit: 0, stockValue: 0 });
  // what he still owes vendors sits next to what customers owe him
  // the same figure Money spent shows ("You still owe"), from the books
  const owedToVendors = seesProfit ? r2((await vendorOutstanding(me.orgId, today)).reduce((t, o) => t + Math.max(0, o.balance), 0)) : 0;
  return { today: shown(day), month: shown(month), lowStock, seesProfit, owedToVendors };
}

const NEW: CreditScore = { score: null, grade: "new", now: null, avgDaysLate: null, promisesKept: 0, promisesBroken: 0, promisesPartly: 0, reasons: [] };

/** Every customer with what they owe now, and how reliably they pay (oldest promise date across their open bills). */
export async function customerRows(orgId: number, today: string): Promise<CustomerRowDTO[]> {
  const [clients, dues, credit, advances] = await Promise.all([listClients(orgId), listDues(orgId, "receive"), creditScores(orgId, today), getDb().then((db) => advancesLeft(db, orgId))]);
  const owing = new Map<number, { balance: number; overdue: number; openBills: number; promisedOn: string | null }>();
  for (const d of dues) {
    if (d.status !== "open" && d.status !== "part_paid") continue;
    const e = owing.get(d.partyId) ?? { balance: 0, overdue: 0, openBills: 0, promisedOn: null };
    e.balance += d.balance;
    e.openBills += 1;
    // late = past the day they promised, else past the due date
    if (billLateness(d, today) !== "on_time") e.overdue += d.balance;
    if (d.promisedOn && (!e.promisedOn || d.promisedOn < e.promisedOn)) e.promisedOn = d.promisedOn;
    owing.set(d.partyId, e);
  }
  return clients.map((c) => {
    const o = owing.get(c.id);
    return { ...c, balance: r2(o?.balance ?? 0), advance: advances.get(c.id) ?? 0, overdue: r2(o?.overdue ?? 0), openBills: o?.openBills ?? 0, promisedOn: o?.promisedOn ?? null, credit: credit.get(c.id) ?? NEW };
  });
}
