import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ApiError, getDb, queryRows } from "@/modules/platform";
import { accounts } from "./schema";
import { organizations } from "@/modules/platform/schema";
import { balancesByCode, listVouchers, vendorOutstanding } from "./books";
import { debitNature, type AccountType } from "./chart-of-accounts";
import type { Line, Section, Statement } from "./types";
import { addDays, r2, sum2 } from "@/modules/platform/client";
import type { Actor } from "@/modules/identity";

/**
 * Financial statements for one entity, or several side by side (EO consolidation: accounts are
 * matched by code; each entity gets a column and there is a total).
 * Amounts are shown in their natural sign (an asset or expense with a debit balance is positive;
 * income, liabilities and funds with a credit balance are positive).
 */

const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Entities the person may see the books of (all, or the one asked for). */
export async function bookEntities(a: Actor, scope: "active" | "all" | number) {
  const ok = a.entities.filter((e) => e.permissions.includes("accounts.view"));
  const pick = scope === "all" ? ok : ok.filter((e) => e.id === (scope === "active" ? a.orgId : scope));
  if (!pick.length) throw new ApiError(403, "forbidden", "Your role can't see these books");
  return pick.map((e) => ({ id: e.id, name: e.name }));
}

async function chart(orgIds: number[]) {
  const db = await getDb();
  const rows = await db.select().from(accounts).where(inArray(accounts.orgId, orgIds)).orderBy(asc(accounts.code), asc(accounts.orgId));
  const byCode = new Map<string, { code: string; name: string; group: string; type: AccountType; isCash: boolean }>();
  for (const a of rows) if (!byCode.has(a.code)) byCode.set(a.code, { code: a.code, name: a.name, group: a.groupName, type: a.type, isCash: a.isCash });
  return byCode;
}

function lineFor(c: { code: string; name: string; group: string; type: AccountType }, bal: Map<number, number> | undefined, ids: number[], natural = true): Line {
  const values = ids.map((id) => {
    const v = bal?.get(id) ?? 0;
    return r2(natural && !debitNature(c.type) ? -v : v);
  });
  return { code: c.code, name: c.name, group: c.group, type: c.type, values, total: sum2(values) };
}

function section(title: string, lines: Line[], n: number): Section {
  const kept = lines.filter((l) => l.values.some((v) => Math.abs(v) >= 0.005));
  const values = Array.from({ length: n }, (_, i) => sum2(kept.map((l) => l.values[i])));
  return { title, lines: kept, values, total: sum2(values) };
}

export async function trialBalance(ents: { id: number; name: string }[], asOn: string): Promise<Statement> {
  const ids = ents.map((e) => e.id);
  const [c, bal] = await Promise.all([chart(ids), balancesByCode(ids, null, asOn)]);
  // debit balances on the left, credit balances on the right (per account, all entities combined)
  const all = [...c.values()].map((x) => lineFor(x, bal.get(x.code), ids, false));
  const dr = section("Debit balances", all.filter((l) => l.total > 0), ids.length);
  const cr = section("Credit balances", all.filter((l) => l.total < 0).map((l) => ({ ...l, values: l.values.map((v) => -v), total: -l.total })), ids.length);
  return {
    kind: "tb", title: "Trial balance", period: `as on ${fmt(asOn)}`, entities: ents, sections: [dr, cr],
    footer: [{ label: "Difference (must be zero)", values: dr.values.map((v, i) => r2(v - cr.values[i])), total: r2(dr.total - cr.total) }],
    balanced: Math.abs(dr.total - cr.total) < 0.01,
  };
}

export async function incomeExpenditure(ents: { id: number; name: string }[], from: string, to: string): Promise<Statement> {
  const ids = ents.map((e) => e.id);
  const [c, bal] = await Promise.all([chart(ids), balancesByCode(ids, from, to)]);
  const lines = [...c.values()].map((x) => lineFor(x, bal.get(x.code), ids));
  const inc = section("Income", lines.filter((l) => l.type === "income"), ids.length);
  const exp = section("Expenditure", lines.filter((l) => l.type === "expense"), ids.length);
  const surplus = inc.values.map((v, i) => r2(v - exp.values[i]));
  return {
    kind: "ie", title: "Income & Expenditure account", period: `${fmt(from)} – ${fmt(to)}`, entities: ents, sections: [inc, exp],
    footer: [{ label: sum2(surplus) >= 0 ? "Surplus (income more than expenditure)" : "Deficit (expenditure more than income)", values: surplus, total: sum2(surplus), emphasis: true }],
  };
}

export async function balanceSheet(ents: { id: number; name: string }[], asOn: string): Promise<Statement> {
  const ids = ents.map((e) => e.id);
  const [c, bal] = await Promise.all([chart(ids), balancesByCode(ids, null, asOn)]);
  const lines = [...c.values()].map((x) => lineFor(x, bal.get(x.code), ids));
  const by = (t: AccountType) => lines.filter((l) => l.type === t);
  // accumulated surplus = all income − all expenditure to date (belongs to the general fund)
  const surplus = ids.map((_, i) => r2(sum2(by("income").map((l) => l.values[i])) - sum2(by("expense").map((l) => l.values[i]))));
  const funds = section("Funds", [...by("fund"), { code: "3999", name: "Surplus / (deficit) to date", group: "Funds", type: "fund", values: surplus, total: sum2(surplus) }], ids.length);
  const liab = section("Liabilities", by("liability"), ids.length);
  const assets = section("Assets", by("asset"), ids.length);
  const left = funds.values.map((v, i) => r2(v + liab.values[i]));
  return {
    kind: "bs", title: "Balance sheet", period: `as on ${fmt(asOn)}`, entities: ents, sections: [funds, liab, assets],
    footer: [
      { label: "Funds + liabilities", values: left, total: sum2(left) },
      { label: "Assets", values: assets.values, total: assets.total },
    ],
    balanced: Math.abs(sum2(left) - assets.total) < 0.01,
  };
}

/** Receipts & Payments: cash and bank only — what came in, what went out, opening and closing. */
export async function receiptsPayments(ents: { id: number; name: string }[], from: string, to: string): Promise<Statement> {
  const ids = ents.map((e) => e.id);
  const db = await getDb();
  const [c, before, atEnd] = await Promise.all([chart(ids), balancesByCode(ids, null, addDays(from, -1)), balancesByCode(ids, null, to)]);
  const cashCodes = [...c.values()].filter((x) => x.isCash).map((x) => x.code);
  const cashTotal = (m: Map<string, Map<number, number>>) => ids.map((id) => r2(sum2(cashCodes.map((code) => m.get(code)?.get(id) ?? 0))));
  const list = sql.join(ids.map((i) => sql`${i}`), sql`, `);
  // for each voucher touching cash/bank: its other (non-cash) lines are what the money was for
  const rows = await queryRows<{ org_id: number; code: string; amt: string }>(db, sql`
    select v.org_id, a.code, sum(l.credit - l.debit) as amt
    from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
    where v.org_id in (${list}) and v.voucher_date between ${from} and ${to} and not a.is_cash
      and exists (select 1 from voucher_lines l2 join accounts a2 on a2.id = l2.account_id where l2.voucher_id = v.id and a2.is_cash)
    group by 1, 2`);
  const rec = new Map<string, Map<number, number>>();
  const pay = new Map<string, Map<number, number>>();
  for (const r of rows) {
    const v = Number(r.amt);
    const target = v >= 0 ? rec : pay;
    const m = target.get(r.code) ?? new Map<number, number>();
    m.set(Number(r.org_id), (m.get(Number(r.org_id)) ?? 0) + Math.abs(v));
    target.set(r.code, m);
  }
  const mk = (m: Map<string, Map<number, number>>) => [...m.keys()].sort().map((code) => lineFor({ ...c.get(code)!, type: "asset" }, m.get(code), ids));
  const opening = cashTotal(before);
  const closing = cashTotal(atEnd);
  const receipts = section("Receipts", mk(rec), ids.length);
  const payments = section("Payments", mk(pay), ids.length);
  return {
    kind: "rp", title: "Receipts & Payments account", period: `${fmt(from)} – ${fmt(to)}`, entities: ents,
    sections: [
      { title: "Opening cash & bank", lines: [], values: opening, total: sum2(opening) },
      receipts,
      payments,
    ],
    footer: [{ label: "Closing cash & bank", values: closing, total: sum2(closing), emphasis: true }],
    balanced: ids.every((_, i) => Math.abs(opening[i] + receipts.values[i] - payments.values[i] - closing[i]) < 0.01),
  };
}

/** Account statement with running balance (one entity). */
export async function ledger(orgId: number, accountId: number, from: string, to: string) {
  const db = await getDb();
  const [acc] = await db.select().from(accounts).where(and(eq(accounts.id, accountId), eq(accounts.orgId, orgId)));
  if (!acc) throw new ApiError(404, "not_found", "Account not found");
  const nat = debitNature(acc.type) ? 1 : -1;
  const [opening, vs] = await Promise.all([balancesByCode([orgId], null, addDays(from, -1)), listVouchers(orgId, { from, to, accountId })]);
  const open = opening.get(acc.code)?.get(orgId) ?? 0;
  let run = open * nat;
  const entries = vs.map((v) => {
    const mine = v.lines.filter((l) => l.accountId === accountId);
    const debit = r2(sum2(mine.map((l) => l.debit)));
    const credit = r2(sum2(mine.map((l) => l.credit)));
    run = r2(run + (debit - credit) * nat);
    const others = v.lines.filter((l) => l.accountId !== accountId).map((l) => l.account);
    return { id: v.id, date: v.date, voucherNo: v.voucherNo, narration: v.narration, against: [...new Set(others)].join(", "), debit, credit, balance: run, reversed: !!v.reversedById || !!v.reversesId, supplier: mine.find((l) => l.supplier)?.supplier ?? null };
  });
  return {
    account: { id: acc.id, code: acc.code, name: acc.name, type: acc.type },
    period: `${fmt(from)} – ${fmt(to)}`,
    opening: r2(open * nat),
    entries,
    closing: run,
    totals: { debit: r2(sum2(entries.map((e) => e.debit))), credit: r2(sum2(entries.map((e) => e.credit))) },
  };
}

export async function vendorsReport(ents: { id: number; name: string }[], asOn: string) {
  const db = await getDb();
  const names = new Map((await db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(inArray(organizations.id, ents.map((e) => e.id)))).map((o) => [o.id, o.name]));
  const perEntity = await Promise.all(ents.map(async (e) => (await vendorOutstanding(e.id, asOn)).map((v) => ({ ...v, entity: names.get(e.id) ?? e.name }))));
  return { period: `as on ${fmt(asOn)}`, rows: perEntity.flat() };
}
