import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb, queryRows } from "@/modules/platform";
import { items } from "@/modules/catalog/schema";
import { salesDays } from "@/modules/sales/schema";
import { suppliers } from "@/modules/parties/schema";
import type { Actor } from "@/modules/identity";
import { addDays, todayIST } from "@/modules/platform/client";
import { issue, receive } from "@/modules/inventory";
import { post } from "@/modules/finance";
import { receiveDirect } from "@/modules/procurement";
import { getOrCreateSheet, saveLines, submitSheet } from "@/modules/planning";
import { closeDay, saveDay } from "@/modules/sales";

/**
 * Demo / training data: ~6 months of daily sales (with weekend and festival peaks), monthly
 * projections, vendor purchases and a few donations — entered through the normal functions so
 * stock, documents and audit stay consistent. Days that already have a sales sheet are skipped.
 * Not available in production.
 */

/** typical daily sale per product (by name) on an ordinary weekday */
const BASE: Record<string, number> = {
  Laddu: 220,
  "Kalyana Laddu": 30,
  Vada: 110,
  Appam: 70,
  Pulihora: 11,
  "Chakkera Pongali": 7,
  Daddojanam: 5.5,
  "Katte Pongali": 4.5,
  Kesari: 4,
  Panchamrutham: 6,
};

/** festival peaks (2026, approximate) */
const PEAKS: [string, string, number][] = [
  ["2026-08-15", "2026-08-16", 1.5], // Varalakshmi Vratam
  ["2026-09-14", "2026-09-16", 1.6], // Vinayaka Chavithi
  ["2026-10-11", "2026-10-20", 1.9], // Dasara / Navaratri
  ["2026-11-08", "2026-11-09", 1.5], // Deepavali
];

/** deterministic pseudo-random (same history every run for the same entity) */
function rng(seed: number) {
  let x = seed || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10000) / 10000;
  };
}

function factor(day: string): number {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
  let f = dow === 0 || dow === 6 ? 1.35 : dow === 1 ? 1.1 : 1; // weekends; Mondays (Shiva)
  if (day.slice(5, 7) === "11" && dow === 1) f *= 1.3; // Karthika Mondays
  for (const [a, b, k] of PEAKS) if (day >= a && day <= b) f *= k;
  return f;
}

export async function loadDemoHistory(me: Actor, orgId: number, days = 180): Promise<{ days: number; skipped: number }> {
  if (process.env.NODE_ENV === "production") throw new Error("Demo data is not available in production");
  const a: Actor = { ...me, orgId };
  const db = await getDb();
  const products = (await db.select().from(items).where(and(eq(items.orgId, orgId), eq(items.itemType, "finished_good"), eq(items.active, true)))).filter((p) => BASE[p.name] !== undefined);
  const raw = await db.select().from(items).where(and(eq(items.orgId, orgId), eq(items.itemType, "raw_material"), eq(items.active, true)));
  const vendors = await db.select().from(suppliers).where(and(eq(suppliers.orgId, orgId), eq(suppliers.active, true)));
  const existing = new Set((await db.select({ d: salesDays.saleDate }).from(salesDays).where(eq(salesDays.orgId, orgId))).map((r) => r.d));
  const scale = orgId % 2 === 0 ? 0.65 : 1; // the second temple is smaller
  const rand = rng(orgId * 7919);
  const today = todayIST();
  const start = addDays(today, -days);
  const monthTotals = new Map<string, Map<number, number>>();
  let done = 0;
  let skipped = 0;

  for (let day = start; day < today; day = addDays(day, 1)) {
    const f = factor(day) * scale;
    const lines = products.map((p) => {
      const decimal = p.name !== "Laddu" && !["Kalyana Laddu", "Vada", "Appam"].includes(p.name);
      const q = BASE[p.name] * f * (0.85 + rand() * 0.3);
      return { itemId: p.id, qty: decimal ? Math.round(q * 2) / 2 : Math.max(1, Math.round(q)), rate: null };
    });
    const m = day.slice(0, 7);
    const mt = monthTotals.get(m) ?? new Map<number, number>();
    for (const l of lines) mt.set(l.itemId, (mt.get(l.itemId) ?? 0) + l.qty);
    monthTotals.set(m, mt);
    if (existing.has(day)) {
      skipped++;
      continue;
    }
    // what was made that morning, then the day's sales, then close (stock out, FEFO)
    await db.transaction(async (tx) => {
      for (const l of lines) await receive(tx, a, { itemId: l.itemId, qty: l.qty, receivedOn: day, note: "Demo: made today" });
    });
    await saveDay(a, day, { lines, notes: null });
    await db.transaction((tx) => closeDay(tx, a, day));
    done++;

    // purchases on the 1st and 15th; a donation every few weeks
    const dd = +day.slice(8);
    if ((dd === 1 || dd === 15) && vendors.length && raw.length) {
      for (const v of vendors.slice(0, 3)) {
        const mine = raw.filter((r) => r.preferredSupplierId === v.id);
        if (!mine.length) continue;
        await db.transaction((tx) =>
          receiveDirect(tx, a, {
            source: "vendor",
            supplierId: v.id,
            receivedOn: day,
            invoiceNo: `INV-${day.replaceAll("-", "")}-${v.id}`,
            notes: "Demo purchase",
            lines: mine.map((r) => ({ itemId: r.id, qty: Math.round((20 + rand() * 60) * scale), rate: Number(r.purchasePrice ?? 50) })),
          }),
        );
      }
    }
    if (dd % 20 === 7 && raw.length) {
      const it = raw[Math.floor(rand() * raw.length)];
      await db.transaction((tx) =>
        receiveDirect(tx, a, {
          source: "donor",
          donor: { name: ["Sri K. Ramaiah", "Smt. Lakshmi Devi", "Sri V. Prasad", "Smt. Annapurna"][Math.floor(rand() * 4)], phone: null, address: null, pan: null },
          receivedOn: day,
          notes: "Demo donation",
          lines: [{ itemId: it.id, qty: Math.round(10 + rand() * 40), rate: Number(it.purchasePrice ?? 60) }],
        }),
      );
    }
  }

  // monthly projections ≈ what was sold (±12%), submitted
  const who = { orgId, username: me.username };
  for (const [period, totals] of monthTotals) {
    // a month still running is projected for all its days
    const [py, pm] = period.split("-").map(Number);
    const monthDays = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    const soFar = period === today.slice(0, 7) ? Math.max(1, +today.slice(8) - 1) : monthDays;
    const { sheet, lines } = await getOrCreateSheet(who, period);
    if (sheet.status !== "draft" || lines.length) continue;
    const proj = [...totals].map(([itemId, q]) => {
      const p = products.find((x) => x.id === itemId)!;
      const whole = ["Laddu", "Kalyana Laddu", "Vada", "Appam"].includes(p.name);
      const v = Math.min(10000, (q * monthDays) / soFar * (0.9 + rand() * 0.22));
      return { itemId, qty: whole ? Math.round(v) : Math.round(v * 2) / 2, source: "manual" as const, confidence: null, needsReview: false };
    });
    await saveLines(who, sheet.id, proj);
    await submitSheet(who, sheet.id);
  }
  await demoMoney(a, start, today, scale, rand);
  return { days: done, skipped };
}

/**
 * Money side of the demo (once per entity): kitchen use of bought materials, weekly bank
 * deposit of counter cash, monthly hundi, salaries, electricity, vendor payments.
 */
async function demoMoney(a: Actor, start: string, today: string, scale: number, rand: () => number) {
  const db = await getDb();
  const seen = await queryRows(db, sql`select 1 from vouchers where org_id = ${a.orgId} and source = 'manual' and narration like 'Demo:%' limit 1`);
  if (seen.length) return;
  const accs = await queryRows<{ id: number; code: string }>(db, sql`select id, code from accounts where org_id = ${a.orgId}`);
  const id = (code: string) => accs.find((r) => r.code === code)!.id;
  const sys = { orgId: a.orgId, username: a.username };
  /** Dr one account, Cr another, same rounded amount */
  const two = (dr: string, cr: string, amt: number) => [{ accountId: id(dr), debit: Math.round(amt) }, { accountId: id(cr), credit: Math.round(amt) }];
  const pv = (date: string, narration: string, lines: { accountId?: number; key?: string; debit?: number; credit?: number; supplierId?: number }[], type: "receipt" | "payment" | "contra" = "payment", partyName?: string) =>
    db.transaction((tx) => post(tx, sys, { type, date, narration: `Demo: ${narration}`, partyName, lines }, { ignoreLock: true }));

  for (let day = start; day < today; day = addDays(day, 1)) {
    const dd = +day.slice(8);
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    // materials bought on the 1st / 15th are used by the kitchen over the fortnight (≈90%)
    if (dd === 14 || dd === 28) {
      const bought = await queryRows<{ item_id: number; qty: string }>(db, sql`
        select l.item_id, sum(l.qty) as qty from grn_lines l join goods_receipts r on r.id = l.grn_id
        where r.org_id = ${a.orgId} and r.received_on between ${addDays(day, -13)} and ${day} group by 1`);
      for (const b of bought) {
        const qty = Math.floor(Number(b.qty) * 0.9);
        if (qty <= 0) continue;
        try {
          await db.transaction((tx) => issue(tx, a, { itemId: Number(b.item_id), qty, date: day, note: "Demo: kitchen use" }));
        } catch {
          /* not enough usable stock (expired lots) — skip */
        }
      }
    }
    // Monday: last week's counter cash goes to the bank
    if (dow === 1) {
      const wk = await queryRows<{ amt: string }>(db, sql`
        select coalesce(sum(l.qty * coalesce(l.rate, 0)), 0) as amt from sales_lines l join sales_days d on d.id = l.sales_day_id
        where d.org_id = ${a.orgId} and d.status = 'closed' and d.sale_date between ${addDays(day, -7)} and ${addDays(day, -1)}`);
      const amt = Math.floor(Number(wk[0].amt) / 100) * 100;
      if (amt > 0) await pv(day, "counter cash deposited", [{ accountId: id("1111"), debit: amt }, { accountId: id("1101"), credit: amt }], "contra");
    }
    if (dd === 2) await pv(day, "hundi counting", two("1111", "4201", (180000 + rand() * 120000) * scale), "receipt");
    if (dd === 7) {
      await pv(day, "salaries of last month", two("5201", "1111", 145000 * scale));
      await pv(day, "electricity & water", two("5401", "1111", (14000 + rand() * 6000) * scale));
    }
    if (dd === 10 && rand() < 0.5) await pv(day, "pooja materials", two("5301", "1102", 9000 * scale));
    // the 20th: pay each vendor what was owed a month ago
    if (dd === 20) {
      const owed = await queryRows<{ supplier_id: number; name: string; amt: string }>(db, sql`
        select l.supplier_id, s.name, sum(l.credit - l.debit) as amt from voucher_lines l join vouchers v on v.id = l.voucher_id
          join accounts ac on ac.id = l.account_id join suppliers s on s.id = l.supplier_id
        where v.org_id = ${a.orgId} and ac.system_key = 'creditors' and v.voucher_date <= ${addDays(day, -25)} group by 1, 2`);
      const paid = await queryRows<{ supplier_id: number; amt: string }>(db, sql`
        select l.supplier_id, sum(l.debit) as amt from voucher_lines l join vouchers v on v.id = l.voucher_id join accounts ac on ac.id = l.account_id
        where v.org_id = ${a.orgId} and ac.system_key = 'creditors' and v.voucher_date > ${addDays(day, -25)} group by 1`);
      for (const o of owed) {
        const due = Math.floor(Number(o.amt) - Number(paid.find((p) => p.supplier_id === o.supplier_id)?.amt ?? 0));
        if (due > 0) await pv(day, `bill payment`, [{ key: "creditors", debit: due, supplierId: Number(o.supplier_id) }, { accountId: id("1111"), credit: due }], "payment", o.name);
      }
    }
  }
}
