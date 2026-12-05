import "server-only";
import { sql } from "drizzle-orm";
import { ApiError, getDb, queryRows } from "@/modules/platform";
import type { Actor } from "@/modules/identity";
import { addDays, fyOf, todayIST } from "@/modules/platform/client";

/**
 * EO dashboard: the same metrics for every entity the person may see (dashboard.view there),
 * per entity and added up. Money is in rupees.
 *
 *  - sales = Σ qty × rate of daily-sales sheets (open and closed)
 *  - projection = Σ projected qty × price in force on the 1st of that month (month / year only)
 *  - purchases = vendor receipts at their rate · donations = donated goods at estimated value
 *  - wastage = expired stock written off, valued at selling price (products) or usual purchase price
 *  - pending = days in the period (up to today) whose sales sheet is missing or not closed
 */

export type Grain = "day" | "week" | "month" | "year";
export const GRAINS: Grain[] = ["day", "week", "month", "year"];

export interface EntityMetrics {
  id: number;
  name: string;
  sales: number;
  salesPrev: number;
  projection: number | null;
  purchases: number;
  donations: number;
  wastage: number;
  productionRuns: number;
  openPos: number;
  openPoValue: number;
  daysExpected: number;
  daysClosed: number;
  daysOpen: number;
  /** sales per trend bucket, aligned with DashboardDTO.buckets */
  trend: number[];
}

export interface DashboardDTO {
  grain: Grain;
  from: string;
  to: string;
  label: string;
  /** what the comparison covers (same number of days when the period is still running) */
  prevLabel: string;
  /** the period is still running (the last trend point is "so far") */
  partial: boolean;
  /** share of the period's days already gone (1 when over) — to judge projections on pace */
  elapsedShare: number;
  buckets: { key: string; label: string; from: string; to: string }[];
  entities: EntityMetrics[];
  topProducts: { name: string; amount: number; qty: number; unit: string }[];
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const lastOfMonth = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
const fmtDay = (d: string) => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`;

/** The bucket (period) of a grain that contains `d`. */
function bucketOf(grain: Grain, d: string): { key: string; label: string; from: string; to: string } {
  const y = +d.slice(0, 4);
  const m = +d.slice(5, 7);
  if (grain === "day") return { key: d, label: fmtDay(d), from: d, to: d };
  if (grain === "week") {
    const dow = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
    const from = addDays(d, -dow);
    return { key: from, label: `Week of ${fmtDay(from)}`, from, to: addDays(from, 6) };
  }
  if (grain === "month") return { key: d.slice(0, 7), label: `${MON[m - 1]} ${y}`, from: `${d.slice(0, 7)}-01`, to: lastOfMonth(y, m) };
  const fy = fyOf(y, m);
  return { key: `FY${fy}`, label: `FY ${fy}-${String(fy + 1).slice(2)}`, from: `${fy}-04-01`, to: `${fy + 1}-03-31` };
}

const TREND_LEN: Record<Grain, number> = { day: 14, week: 12, month: 12, year: 5 };

function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  while (`${y}-${pad(m)}` <= to.slice(0, 7)) {
    out.push(`${y}-${pad(m)}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

type Row = Record<string, unknown>;
const num = (v: unknown) => Number(v ?? 0) || 0;

export async function dashboard(a: Actor, grain: Grain, date: string, only?: number): Promise<DashboardDTO> {
  const visible = a.entities.filter((e) => e.permissions.includes("dashboard.view"));
  if (!visible.length) throw new ApiError(403, "forbidden", "Your role does not allow the dashboard");
  const scope = only ? visible.filter((e) => e.id === only) : visible;
  if (!scope.length) throw new ApiError(404, "not_found", "Entity not found");
  const ids = scope.map((e) => e.id);
  const idList = sql.join(ids.map((i) => sql`${i}`), sql`, `);

  const today = todayIST();
  const cur = bucketOf(grain, date);
  const prevFull = bucketOf(grain, addDays(cur.from, -1));
  // a running period is compared with the same number of days of the previous one
  const partial = cur.to > today && cur.from <= today;
  const elapsed = Math.round((Date.parse(today) - Date.parse(cur.from)) / 86400000);
  const prevTo = partial ? [addDays(prevFull.from, elapsed), prevFull.to].sort()[0] : prevFull.to;
  const prev = { ...prevFull, to: prevTo, label: partial && grain !== "day" ? `${fmtDay(prevFull.from)} – ${fmtDay(prevTo)}` : prevFull.label };
  const buckets = [cur];
  while (buckets.length < TREND_LEN[grain]) buckets.unshift(bucketOf(grain, addDays(buckets[0].from, -1)));
  const trendFrom = buckets[0].from;
  const { from, to } = cur;

  const db = await getDb();
  const q = (s: ReturnType<typeof sql>) => queryRows<Row>(db, s);

  const [sales, receipts, wastage, runs, pos, top] = await Promise.all([
    q(sql`select d.org_id, d.sale_date::text as day, d.status, coalesce(sum(l.qty * coalesce(l.rate, 0)), 0) as amt
          from sales_days d left join sales_lines l on l.sales_day_id = d.id
          where d.org_id in (${idList}) and d.sale_date between ${trendFrom < prev.from ? trendFrom : prev.from} and ${to}
          group by 1, 2, 3`),
    q(sql`select r.org_id, r.source, coalesce(sum(l.qty * coalesce(l.rate, 0)), 0) as amt
          from goods_receipts r join grn_lines l on l.grn_id = r.id
          where r.org_id in (${idList}) and r.received_on between ${from} and ${to}
          group by 1, 2`),
    q(sql`select m.org_id, coalesce(sum(-m.qty * coalesce(
              (select p.price from item_prices p where p.item_id = i.id and p.effective_from <= m.move_date order by p.effective_from desc limit 1),
              i.purchase_price, 0)), 0) as amt
          from stock_moves m join items i on i.id = m.item_id
          where m.org_id in (${idList}) and m.type = 'expiry_writeoff' and m.move_date between ${from} and ${to}
          group by 1`),
    q(sql`select org_id, count(distinct doc_no) as n from stock_moves
          where org_id in (${idList}) and type = 'production' and move_date between ${from} and ${to}
          group by 1`),
    q(sql`select o.org_id, count(distinct o.id) as n, coalesce(sum(greatest(l.qty - l.received_qty, 0) * coalesce(l.rate, 0)), 0) as amt
          from purchase_orders o join po_lines l on l.po_id = o.id
          where o.org_id in (${idList}) and o.status in ('ordered', 'partly_received')
          group by 1`),
    q(sql`select i.name, u.code as unit, sum(l.qty) as qty, sum(l.qty * coalesce(l.rate, 0)) as amt
          from sales_days d join sales_lines l on l.sales_day_id = d.id join items i on i.id = l.item_id join units u on u.id = i.unit_id
          where d.org_id in (${idList}) and d.sale_date between ${from} and ${to}
          group by 1, 2 order by 4 desc limit 10`),
  ]);

  // projection value (month and year views)
  const proj = new Map<number, number>();
  if (grain === "month" || grain === "year") {
    const months = monthsBetween(from, to);
    const rows = await q(sql`select s.org_id, coalesce(sum(l.qty * coalesce(
              (select p.price from item_prices p where p.item_id = l.item_id and p.effective_from <= (s.period || '-01')::date order by p.effective_from desc limit 1), 0)), 0) as amt
          from projection_sheets s join projection_lines l on l.sheet_id = s.id
          where s.org_id in (${idList}) and s.period in (${sql.join(months.map((m) => sql`${m}`), sql`, `)})
          group by 1`);
    for (const r of rows) proj.set(num(r.org_id), num(r.amt));
  }

  const lastDay = to < today ? to : today;
  const daysExpected = from > today ? 0 : Math.round((Date.parse(lastDay) - Date.parse(from)) / 86400000) + 1;

  const entities = scope.map((e): EntityMetrics => {
    const mine = sales.filter((r) => num(r.org_id) === e.id);
    const sum = (f: string, t: string) => mine.filter((r) => (r.day as string) >= f && (r.day as string) <= t).reduce((s, r) => s + num(r.amt), 0);
    const inPeriod = mine.filter((r) => (r.day as string) >= from && (r.day as string) <= lastDay);
    const rc = receipts.filter((r) => num(r.org_id) === e.id);
    const po = pos.find((r) => num(r.org_id) === e.id);
    return {
      id: e.id,
      name: e.name,
      sales: sum(from, to),
      salesPrev: sum(prev.from, prev.to),
      projection: grain === "month" || grain === "year" ? (proj.get(e.id) ?? 0) : null,
      purchases: rc.filter((r) => r.source === "vendor").reduce((s, r) => s + num(r.amt), 0),
      donations: rc.filter((r) => r.source === "donor").reduce((s, r) => s + num(r.amt), 0),
      wastage: num(wastage.find((r) => num(r.org_id) === e.id)?.amt),
      productionRuns: num(runs.find((r) => num(r.org_id) === e.id)?.n),
      openPos: num(po?.n),
      openPoValue: num(po?.amt),
      daysExpected,
      daysClosed: inPeriod.filter((r) => r.status === "closed").length,
      daysOpen: inPeriod.filter((r) => r.status === "open").length,
      trend: buckets.map((b) => sum(b.from, b.to)),
    };
  });

  return {
    grain,
    from,
    to,
    label: cur.label,
    prevLabel: prev.label,
    partial,
    elapsedShare: partial ? (elapsed + 1) / (Math.round((Date.parse(cur.to) - Date.parse(cur.from)) / 86400000) + 1) : 1,
    buckets,
    entities,
    topProducts: top.map((r) => ({ name: String(r.name), unit: String(r.unit), qty: num(r.qty), amount: num(r.amt) })),
  };
}
