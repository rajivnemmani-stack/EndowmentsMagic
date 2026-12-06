import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { partyFacts } from "@/modules/parties";
import { getDb, queryRows } from "@/modules/platform";
import { r2 } from "@/modules/platform/client";
import { accounts, voucherLines, vouchers } from "./schema";
import type { VoucherDTO } from "./types";

/** Reading the books: vouchers (day book), balances by account code, vendor ageing. */


export async function listVouchers(orgId: number, o: { from: string; to: string; accountId?: number; id?: number; limit?: number }): Promise<VoucherDTO[]> {
  const db = await getDb();
  const vs = await db
    .select()
    .from(vouchers)
    .where(
      and(
        eq(vouchers.orgId, orgId),
        o.id ? eq(vouchers.id, o.id) : sql`${vouchers.voucherDate} between ${o.from} and ${o.to}`,
        o.accountId ? sql`exists (select 1 from voucher_lines l where l.voucher_id = ${vouchers.id} and l.account_id = ${o.accountId})` : undefined,
      ),
    )
    .orderBy(asc(vouchers.voucherDate), asc(vouchers.id))
    .limit(o.limit ?? 2000);
  if (!vs.length) return [];
  const ls = await db
    .select({ l: voucherLines, code: accounts.code, name: accounts.name })
    .from(voucherLines)
    .innerJoin(accounts, eq(accounts.id, voucherLines.accountId))
    .where(inArray(voucherLines.voucherId, vs.map((v) => v.id)))
    .orderBy(asc(voucherLines.id));
  const vendors = await partyFacts(db, orgId, "supplier", ls.flatMap((x) => (x.l.supplierId ? [x.l.supplierId] : [])));
  return vs.map((v) => {
    const lines = ls
      .filter((x) => x.l.voucherId === v.id)
      .map((x) => ({ accountId: x.l.accountId, code: x.code, account: x.name, debit: Number(x.l.debit), credit: Number(x.l.credit), supplier: x.l.supplierId ? (vendors.get(x.l.supplierId)?.name ?? null) : null, note: x.l.note }));
    return {
      id: v.id, voucherNo: v.voucherNo, type: v.type, date: v.voucherDate, narration: v.narration, source: v.source, sourceRef: v.sourceRef, partyName: v.partyName, partyPan: v.partyPan,
      instrumentRef: v.instrumentRef, reversesId: v.reversesId, reversedById: v.reversedById, createdBy: v.createdBy, createdAt: v.createdAt.toISOString(),
      lines, total: r2(lines.reduce((s, l) => s + l.debit, 0)),
    };
  });
}

/** Σ debit − Σ credit per account code, for one or more entities, between dates (inclusive). */
export async function balancesByCode(orgIds: number[], from: string | null, to: string): Promise<Map<string, Map<number, number>>> {
  const db = await getDb();
  const list = sql.join(orgIds.map((i) => sql`${i}`), sql`, `);
  const r = await queryRows<Record<string, string>>(db, sql`
    select v.org_id, a.code, sum(l.debit - l.credit) as bal
    from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
    where v.org_id in (${list}) and v.voucher_date <= ${to} ${from ? sql`and v.voucher_date >= ${from}` : sql``}
    group by 1, 2`);
  const out = new Map<string, Map<number, number>>();
  for (const x of r) {
    const m = out.get(String(x.code)) ?? new Map<number, number>();
    m.set(Number(x.org_id), Number(x.bal));
    out.set(String(x.code), m);
  }
  return out;
}

/** Vendor balances (what we owe) with ageing by the date of the unpaid receipts (oldest paid first). */
export async function vendorOutstanding(orgId: number, asOn: string) {
  const db = await getDb();
  const r = await queryRows<Record<string, string>>(db, sql`
    select l.supplier_id, v.voucher_date::text as day, l.credit - l.debit as amt
    from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts a on a.id = l.account_id
    where l.supplier_id is not null and v.org_id = ${orgId} and a.system_key = 'creditors' and v.voucher_date <= ${asOn}
    order by v.voucher_date, v.id`);
  const names = await partyFacts(db, orgId, "supplier", r.map((x) => Number(x.supplier_id)));
  const by = new Map<number, { supplierId: number; name: string; bills: { day: string; amt: number }[]; paid: number }>();
  for (const x of r) {
    const id = Number(x.supplier_id);
    const e = by.get(id) ?? { supplierId: id, name: names.get(id)?.name ?? "", bills: [], paid: 0 };
    const amt = Number(x.amt);
    if (amt > 0) e.bills.push({ day: String(x.day), amt });
    else e.paid += -amt;
    by.set(id, e);
  }
  const age = (d: string) => Math.floor((Date.parse(asOn) - Date.parse(d)) / 86400000);
  return [...by.values()]
    .map((e) => {
      let paid = e.paid;
      const buckets = [0, 0, 0, 0];
      let oldest: string | null = null;
      for (const b of e.bills) {
        const left = Math.max(0, b.amt - paid);
        paid = Math.max(0, paid - b.amt);
        if (left <= 0) continue;
        oldest = oldest ?? b.day;
        const a = age(b.day);
        buckets[a <= 30 ? 0 : a <= 60 ? 1 : a <= 90 ? 2 : 3] += left;
      }
      const balance = r2(e.bills.reduce((s, b) => s + b.amt, 0) - e.paid);
      return { supplierId: e.supplierId, name: e.name, balance, buckets: buckets.map(r2), oldest, advance: balance < 0 };
    })
    .filter((e) => Math.abs(e.balance) >= 0.01)
    .sort((x, y) => y.balance - x.balance);
}
