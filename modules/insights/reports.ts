import "server-only";
import { and, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { ApiError, getDb, queryRows } from "@/modules/platform";
import { activeRecipes, materialsFor } from "@/modules/bom";
import { items, units } from "@/modules/catalog/schema";
import { projectionLines, projectionSheets } from "@/modules/planning/schema";
import { stockMoves } from "@/modules/inventory/schema";
import type { Actor } from "@/modules/identity";
import { addDays, type PeriodRange, q3, r2, todayIST } from "@/modules/platform/client";
import { listLots } from "@/modules/inventory";
import { isExpired } from "@/modules/inventory/client";
import { businessKind, type BusinessKind, type Permission } from "@/modules/identity/client";
import { TRADE_REPORTS } from "./trade-reports";

/**
 * Report registry. Each report = metadata + a function returning a generic table, so the screen,
 * CSV export and print layout work for every report without report-specific UI.
 * Add a report: append to REPORTS. (At scale, move heavy ones to SQL views / materialised tables.)
 */

interface ReportColumn {
  key: string;
  label: string;
  kind: "text" | "qty" | "pct" | "money";
}
export type ReportRow = Record<string, string | number | null>;
export interface ReportTable {
  columns: ReportColumn[];
  rows: ReportRow[];
  /** footer row (same keys) */
  totals?: ReportRow;
  notes?: string[];
}
export interface ReportMeta {
  key: string;
  group: "Sales & profit" | "Money owed" | "Sales & production" | "Materials" | "Inventory" | "Purchases & donations" | "Purchases" | "Accounts";
  title: string;
  description: string;
  /** reports show only to roles that can see the underlying module */
  permission: Permission;
}
export interface ReportDef extends ReportMeta {
  /** the kinds of business it is for (default: a temple's) */
  kinds?: BusinessKind[];
  run: (me: Actor, p: PeriodRange) => Promise<ReportTable>;
}
/** Shown to every kind of business. */
const ALL_KINDS: BusinessKind[] = ["temple", "trade"];

const TYPE_LABEL: Record<string, string> = { finished_good: "Finished good", raw_material: "Raw material", packing_material: "Packing material" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (ym: string) => `${MONTHS[+ym.slice(5) - 1]} ${ym.slice(2, 4)}`;

async function itemsWithUnits(orgId: number) {
  const db = await getDb();
  return db
    .select({ id: items.id, name: items.name, type: items.itemType, unit: units.code, sortOrder: items.sortOrder, active: items.active })
    .from(items)
    .innerJoin(units, eq(units.id, items.unitId))
    .where(eq(items.orgId, orgId))
    .orderBy(items.itemType, items.sortOrder, items.id);
}

/** Projected qty per product per month (all sheets, draft or submitted) + which months are submitted. */
async function projections(orgId: number, p: PeriodRange) {
  const db = await getDb();
  const rows = await db
    .select({ itemId: projectionLines.itemId, period: projectionSheets.period, qty: sql<string>`sum(${projectionLines.qty})` })
    .from(projectionLines)
    .innerJoin(projectionSheets, eq(projectionSheets.id, projectionLines.sheetId))
    .where(and(eq(projectionSheets.orgId, orgId), inArray(projectionSheets.period, p.months)))
    .groupBy(projectionLines.itemId, projectionSheets.period);
  const sheets = await db
    .select({ period: projectionSheets.period, status: projectionSheets.status })
    .from(projectionSheets)
    .where(and(eq(projectionSheets.orgId, orgId), inArray(projectionSheets.period, p.months)));
  return { rows: rows.map((r) => ({ ...r, qty: Number(r.qty) })), submitted: sheets.filter((s) => s.status === "submitted").map((s) => s.period) };
}

/** Net ledger qty per item and move type within the period. */
async function movesByType(orgId: number, p: PeriodRange) {
  const db = await getDb();
  const rows = await db
    .select({ itemId: stockMoves.itemId, type: stockMoves.type, qty: sql<string>`sum(${stockMoves.qty})`, docs: sql<number>`count(distinct ${stockMoves.docNo})` })
    .from(stockMoves)
    .where(and(eq(stockMoves.orgId, orgId), gte(stockMoves.moveDate, p.from), lte(stockMoves.moveDate, p.to)))
    .groupBy(stockMoves.itemId, stockMoves.type);
  const get = (itemId: number, type: string) => Number(rows.find((r) => r.itemId === itemId && r.type === type)?.qty ?? 0);
  const docs = (itemId: number, type: string) => Number(rows.find((r) => r.itemId === itemId && r.type === type)?.docs ?? 0);
  return { get, docs };
}

/** Materials implied by product quantities through each product's active recipe (bom module). */
async function explode(orgId: number, productQty: Map<number, number>) {
  const recipes = await activeRecipes(await getDb(), orgId, [...productQty.keys()]);
  return { recipes, need: new Map([...materialsFor(recipes, productQty)].map(([id, n]) => [id, n.required])) };
}

const sum = (rows: ReportRow[], key: string) => q3(rows.reduce((s, r) => s + (typeof r[key] === "number" ? (r[key] as number) : 0), 0));

const REPORTS: ReportDef[] = [
  {
    key: "projection-summary",
    group: "Sales & production",
    title: "Sales projections",
    description: "Projected quantity per product, month by month.",
    permission: "projections.view",
    async run(me, p) {
      const its = (await itemsWithUnits(me.orgId)).filter((i) => i.type === "finished_good");
      const { rows, submitted } = await projections(me.orgId, p);
      const multi = p.months.length > 1;
      const out = its
        .map((it) => {
          const r: ReportRow = { product: it.name, unit: it.unit };
          let total = 0;
          for (const m of p.months) {
            const v = rows.find((x) => x.itemId === it.id && x.period === m)?.qty ?? 0;
            if (multi) r[m] = v || null;
            total += v;
          }
          r.total = q3(total);
          return r;
        })
        .filter((r) => (r.total as number) > 0);
      return {
        columns: [
          { key: "product", label: "Product", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          ...(multi ? p.months.map((m) => ({ key: m, label: monthLabel(m), kind: "qty" as const })) : []),
          { key: "total", label: "Total", kind: "qty" },
        ],
        rows: out,
        notes: [`Months submitted: ${submitted.length} of ${p.months.length}. Draft months are included as currently entered.`, "Totals are per product (never summed across units)."],
      };
    },
  },
  {
    key: "projection-vs-actual",
    group: "Sales & production",
    title: "Projection vs actual",
    description: "What was projected, produced and issued/sold — with variance and accuracy.",
    permission: "projections.view",
    async run(me, p) {
      const [all, { rows }, mv] = await Promise.all([itemsWithUnits(me.orgId), projections(me.orgId, p), movesByType(me.orgId, p)]);
      const its = all.filter((i) => i.type === "finished_good");
      const out = its
        .map((it) => {
          const projected = q3(rows.filter((r) => r.itemId === it.id).reduce((s, r) => s + r.qty, 0));
          const produced = q3(mv.get(it.id, "production"));
          const issued = q3(-mv.get(it.id, "issue"));
          const variance = q3(issued - projected);
          return {
            product: it.name,
            unit: it.unit,
            projected,
            produced,
            issued,
            variance,
            accuracy: projected > 0 ? Math.max(0, q3(100 - (Math.abs(variance) / projected) * 100)) : null,
          };
        })
        .filter((r) => r.projected || r.produced || r.issued);
      return {
        columns: [
          { key: "product", label: "Product", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "projected", label: "Projected", kind: "qty" },
          { key: "produced", label: "Produced", kind: "qty" },
          { key: "issued", label: "Issued / sold", kind: "qty" },
          { key: "variance", label: "Variance (sold − projected)", kind: "qty" },
          { key: "accuracy", label: "Accuracy %", kind: "pct" },
        ],
        rows: out,
        notes: ["Accuracy = 100% − |variance| ÷ projected."],
      };
    },
  },
  {
    key: "production",
    group: "Sales & production",
    title: "Production",
    description: "Quantity produced per product and number of production runs.",
    permission: "inventory.view",
    async run(me, p) {
      const its = (await itemsWithUnits(me.orgId)).filter((i) => i.type === "finished_good");
      const mv = await movesByType(me.orgId, p);
      const rows = its
        .map((it) => ({ product: it.name, unit: it.unit, produced: q3(mv.get(it.id, "production")), runs: mv.docs(it.id, "production") }))
        .filter((r) => r.produced > 0);
      return {
        columns: [
          { key: "product", label: "Product", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "produced", label: "Produced", kind: "qty" },
          { key: "runs", label: "Runs", kind: "qty" },
        ],
        rows,
        totals: { product: "Total runs", runs: sum(rows, "runs") },
      };
    },
  },
  {
    key: "material-requirement",
    group: "Materials",
    title: "Material requirement (purchase plan)",
    description: "Raw & packing materials needed for the projected sales (projection × active BOM), against usable stock today.",
    permission: "bom.view",
    async run(me, p) {
      const [its, { rows }, lots] = await Promise.all([itemsWithUnits(me.orgId), projections(me.orgId, p), listLots(me, {})]);
      const productQty = new Map<number, number>();
      for (const r of rows) productQty.set(r.itemId, (productQty.get(r.itemId) ?? 0) + r.qty);
      const { recipes, need } = await explode(me.orgId, productQty);
      const today = todayIST();
      const out = its
        .filter((it) => need.has(it.id))
        .map((it) => {
          const required = q3(need.get(it.id)!);
          const inStock = q3(lots.filter((l) => l.itemId === it.id && !isExpired(l.expiryDate, today)).reduce((s, l) => s + l.balance, 0));
          return { type: TYPE_LABEL[it.type], material: it.name, unit: it.unit, required, inStock, toBuy: q3(Math.max(0, required - inStock)) };
        });
      const missing = its.filter((it) => (productQty.get(it.id) ?? 0) > 0 && !recipes.has(it.id)).map((it) => it.name);
      return {
        columns: [
          { key: "type", label: "Type", kind: "text" },
          { key: "material", label: "Material", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "required", label: "Required", kind: "qty" },
          { key: "inStock", label: "Usable stock now", kind: "qty" },
          { key: "toBuy", label: "To buy", kind: "qty" },
        ],
        rows: out,
        notes: [
          missing.length ? `No active BOM (not included): ${missing.join(", ")}.` : "",
          "Usable stock = today's non-expired stock; it doesn't yet account for lots that will expire before they're used.",
        ].filter(Boolean),
      };
    },
  },
  {
    key: "material-consumption",
    group: "Materials",
    title: "Material consumption",
    description: "Materials actually consumed by production, compared with what the BOMs say the output should have used.",
    permission: "inventory.view",
    async run(me, p) {
      const [its, mv] = await Promise.all([itemsWithUnits(me.orgId), movesByType(me.orgId, p)]);
      const produced = new Map<number, number>();
      for (const it of its.filter((i) => i.type === "finished_good")) {
        const v = mv.get(it.id, "production");
        if (v) produced.set(it.id, v);
      }
      const { need: standard } = await explode(me.orgId, produced);
      const out = its
        .filter((it) => it.type !== "finished_good")
        .map((it) => {
          const consumed = q3(-mv.get(it.id, "consumption"));
          const std = q3(standard.get(it.id) ?? 0);
          return { type: TYPE_LABEL[it.type], material: it.name, unit: it.unit, consumed, standard: std, variance: q3(consumed - std) };
        })
        .filter((r) => r.consumed || r.standard);
      return {
        columns: [
          { key: "type", label: "Type", kind: "text" },
          { key: "material", label: "Material", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "consumed", label: "Consumed", kind: "qty" },
          { key: "standard", label: "As per current BOM", kind: "qty" },
          { key: "variance", label: "Variance", kind: "qty" },
        ],
        rows: out,
        notes: ["\"As per current BOM\" uses today's active BOM; a non-zero variance usually means the recipe changed during the period."],
      };
    },
  },
  {
    key: "stock-movement",
    kinds: ALL_KINDS,
    group: "Inventory",
    title: "Stock movement (opening → closing)",
    description: "Opening, in, out and closing stock for every item.",
    permission: "inventory.view",
    async run(me, p) {
      const db = await getDb();
      const [its, opening, mv] = await Promise.all([
        itemsWithUnits(me.orgId),
        db
          .select({ itemId: stockMoves.itemId, qty: sql<string>`sum(${stockMoves.qty})` })
          .from(stockMoves)
          .where(and(eq(stockMoves.orgId, me.orgId), lt(stockMoves.moveDate, p.from)))
          .groupBy(stockMoves.itemId),
        movesByType(me.orgId, p),
      ]);
      const out = its
        .map((it) => {
          const open = q3(Number(opening.find((o) => o.itemId === it.id)?.qty ?? 0));
          const r = {
            type: TYPE_LABEL[it.type],
            item: it.name,
            unit: it.unit,
            opening: open,
            received: q3(mv.get(it.id, "receipt")),
            produced: q3(mv.get(it.id, "production")),
            consumed: q3(-mv.get(it.id, "consumption")),
            issued: q3(-mv.get(it.id, "issue")),
            adjusted: q3(mv.get(it.id, "adjustment")),
            writtenOff: q3(-mv.get(it.id, "expiry_writeoff")),
          };
          return { ...r, closing: q3(r.opening + r.received + r.produced - r.consumed - r.issued + r.adjusted - r.writtenOff) };
        })
        .filter((r) => r.opening || r.closing || r.received || r.produced || r.consumed || r.issued || r.adjusted || r.writtenOff);
      return {
        columns: [
          { key: "type", label: "Type", kind: "text" },
          { key: "item", label: "Item", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "opening", label: "Opening", kind: "qty" },
          { key: "received", label: "Received", kind: "qty" },
          { key: "produced", label: "Produced", kind: "qty" },
          { key: "consumed", label: "Consumed", kind: "qty" },
          { key: "issued", label: "Issued / sold", kind: "qty" },
          { key: "adjusted", label: "Adjusted", kind: "qty" },
          { key: "writtenOff", label: "Expired (written off)", kind: "qty" },
          { key: "closing", label: "Closing", kind: "qty" },
        ],
        rows: out,
        notes: ["Closing includes stock that has expired but not yet been written off."],
      };
    },
  },
  {
    key: "expiry-wastage",
    kinds: ALL_KINDS,
    group: "Inventory",
    title: "Expiry & wastage",
    description: "Stock written off as expired in the period, wastage % of stock brought in, and expired stock still on hand.",
    permission: "inventory.view",
    async run(me, p) {
      const [its, mv, lots] = await Promise.all([itemsWithUnits(me.orgId), movesByType(me.orgId, p), listLots(me, { expiredOnly: true })]);
      const today = todayIST();
      const out = its
        .map((it) => {
          const writtenOff = q3(-mv.get(it.id, "expiry_writeoff"));
          const inflow = mv.get(it.id, "receipt") + mv.get(it.id, "production");
          const pending = q3(lots.filter((l) => l.itemId === it.id && isExpired(l.expiryDate, today)).reduce((s, l) => s + l.balance, 0));
          return {
            type: TYPE_LABEL[it.type],
            item: it.name,
            unit: it.unit,
            writtenOff,
            wastagePct: inflow > 0 ? q3((writtenOff / inflow) * 100) : null,
            expiredOnHand: pending,
          };
        })
        .filter((r) => r.writtenOff || r.expiredOnHand);
      return {
        columns: [
          { key: "type", label: "Type", kind: "text" },
          { key: "item", label: "Item", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "writtenOff", label: "Written off (period)", kind: "qty" },
          { key: "wastagePct", label: "Wastage % of received/produced", kind: "pct" },
          { key: "expiredOnHand", label: "Expired, not yet written off (today)", kind: "qty" },
        ],
        rows: out,
      };
    },
  },
];

type SqlRow = Record<string, string | number | null>;
async function q(query: ReturnType<typeof sql>): Promise<SqlRow[]> {
  const db = await getDb();
  return queryRows<SqlRow>(db, query);
}
const m2 = (v: unknown) => r2(Number(v ?? 0));
const msum = (rows: ReportRow[], key: string) => m2(rows.reduce((s, r) => s + (typeof r[key] === "number" ? (r[key] as number) : 0), 0));
const dmy = (d: unknown) => new Date(`${String(d)}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

const MORE_REPORTS: ReportDef[] = [
  {
    key: "daily-sales",
    group: "Sales & production",
    title: "Daily sales register",
    description: "Every sales day in the period: items sold, value, and whether the day was closed.",
    permission: "sales.view",
    async run(me, p) {
      const rows = await q(sql`
        select d.sale_date::text as day, d.doc_no, d.status, d.closed_by, d.source_image_path is not null as photo,
          count(l.id) as lines, coalesce(sum(l.qty * coalesce(l.rate, 0)), 0) as value
        from sales_days d left join sales_lines l on l.sales_day_id = d.id
        where d.org_id = ${me.orgId} and d.sale_date between ${p.from} and ${p.to}
        group by d.id order by d.sale_date`);
      const out: ReportRow[] = rows.map((r) => ({ date: dmy(r.day), doc: String(r.doc_no), products: Number(r.lines), value: m2(r.value), status: r.status === "closed" ? "Closed" : "Open — not in stock or books yet", paper: r.photo ? "Yes" : "" }));
      const missing: string[] = [];
      for (let d = p.from; d <= p.to && d < todayIST(); d = addDays(d, 1)) if (!rows.some((r) => r.day === d)) missing.push(dmy(d));
      return {
        columns: [
          { key: "date", label: "Date", kind: "text" },
          { key: "doc", label: "Sheet no.", kind: "text" },
          { key: "products", label: "Products", kind: "qty" },
          { key: "value", label: "Sales value (₹)", kind: "money" },
          { key: "status", label: "Status", kind: "text" },
          { key: "paper", label: "Paper sheet attached", kind: "text" },
        ],
        rows: out,
        totals: { date: `${out.length} days`, value: msum(out, "value") },
        notes: missing.length ? [`No sales entered for ${missing.length} day(s): ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? "…" : ""}`] : [],
      };
    },
  },
  {
    key: "sales-by-product",
    group: "Sales & production",
    title: "Sales by product (value)",
    description: "Quantity and rupee value sold per product, with the average price — closed days only.",
    permission: "sales.view",
    async run(me, p) {
      const rows = await q(sql`
        select i.name, u.code as unit, sum(l.qty) as qty, sum(l.qty * coalesce(l.rate, 0)) as value
        from sales_lines l join sales_days d on d.id = l.sales_day_id join items i on i.id = l.item_id join units u on u.id = i.unit_id
        where d.org_id = ${me.orgId} and d.status = 'closed' and d.sale_date between ${p.from} and ${p.to}
        group by i.id, u.code order by value desc`);
      const total = rows.reduce((s, r) => s + Number(r.value), 0);
      const out: ReportRow[] = rows.map((r) => ({ product: String(r.name), unit: String(r.unit), qty: q3(Number(r.qty)), avg: Number(r.qty) ? m2(Number(r.value) / Number(r.qty)) : null, value: m2(r.value), share: total ? q3((Number(r.value) / total) * 100) : null }));
      return {
        columns: [
          { key: "product", label: "Product", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "qty", label: "Quantity sold", kind: "qty" },
          { key: "avg", label: "Average price (₹)", kind: "money" },
          { key: "value", label: "Value (₹)", kind: "money" },
          { key: "share", label: "Share of sales", kind: "pct" },
        ],
        rows: out,
        totals: { product: "Total", value: m2(total), share: total ? 100 : null },
      };
    },
  },
  {
    key: "material-receipts",
    group: "Purchases & donations",
    title: "Material receipts register",
    description: "Every material receipt (MR) — bought from vendors or given by donors — with value.",
    permission: "purchases.view",
    async run(me, p) {
      const rows = await q(sql`
        select r.grn_no, r.received_on::text as day, r.source, coalesce(s.name, r.donor_name) as party, r.invoice_no,
          count(l.id) as lines, coalesce(sum(l.qty * coalesce(l.rate, 0)), 0) as value
        from goods_receipts r join grn_lines l on l.grn_id = r.id left join suppliers s on s.id = r.supplier_id
        where r.org_id = ${me.orgId} and r.received_on between ${p.from} and ${p.to}
        group by r.id, s.name order by r.received_on, r.id`);
      const out: ReportRow[] = rows.map((r) => ({ date: dmy(r.day), mr: String(r.grn_no), from: r.source === "vendor" ? "Vendor" : "Donor", party: String(r.party ?? ""), invoice: r.invoice_no ? String(r.invoice_no) : "", items: Number(r.lines), value: m2(r.value) }));
      const bought = m2(rows.filter((r) => r.source === "vendor").reduce((s, r) => s + Number(r.value), 0));
      const donated = m2(rows.filter((r) => r.source === "donor").reduce((s, r) => s + Number(r.value), 0));
      return {
        columns: [
          { key: "date", label: "Date", kind: "text" },
          { key: "mr", label: "MR no.", kind: "text" },
          { key: "from", label: "From", kind: "text" },
          { key: "party", label: "Vendor / donor", kind: "text" },
          { key: "invoice", label: "Bill no.", kind: "text" },
          { key: "items", label: "Items", kind: "qty" },
          { key: "value", label: "Value (₹)", kind: "money" },
        ],
        rows: out,
        totals: { date: `${out.length} receipts`, value: msum(out, "value") },
        notes: [`Bought: ₹${bought.toLocaleString("en-IN")} · Donated: ₹${donated.toLocaleString("en-IN")}`],
      };
    },
  },
  {
    key: "purchases-by-vendor",
    kinds: ALL_KINDS,
    group: "Purchases & donations",
    title: "Purchases by vendor",
    description: "Value bought from each vendor in the period, and what is still owed to them today.",
    permission: "purchases.view",
    async run(me, p) {
      const rows = await q(sql`
        select s.id, s.name, count(distinct r.id) as receipts, coalesce(sum(l.qty * coalesce(l.rate, 0)), 0) as value,
          (select coalesce(sum(vl.credit - vl.debit), 0) from voucher_lines vl join accounts a on a.id = vl.account_id
             where vl.supplier_id = s.id and a.system_key = 'creditors') as owed
        from suppliers s join goods_receipts r on r.supplier_id = s.id and r.received_on between ${p.from} and ${p.to}
          join grn_lines l on l.grn_id = r.id
        where s.org_id = ${me.orgId} group by s.id order by value desc`);
      const out: ReportRow[] = rows.map((r) => ({ vendor: String(r.name), receipts: Number(r.receipts), value: m2(r.value), owed: m2(r.owed) }));
      return {
        columns: [
          { key: "vendor", label: "Vendor", kind: "text" },
          { key: "receipts", label: "Receipts", kind: "qty" },
          { key: "value", label: "Bought (₹)", kind: "money" },
          { key: "owed", label: "Owed today (₹)", kind: "money" },
        ],
        rows: out,
        totals: { vendor: "Total", receipts: sum(out, "receipts"), value: msum(out, "value"), owed: msum(out, "owed") },
      };
    },
  },
  {
    key: "donations-in-kind",
    group: "Purchases & donations",
    title: "Donations in kind",
    description: "Materials given by donors: who gave what, how much, and its value.",
    permission: "purchases.view",
    async run(me, p) {
      const rows = await q(sql`
        select r.received_on::text as day, r.grn_no, r.donor_name, r.donor_phone, r.donor_pan, i.name as item, u.code as unit, l.qty, coalesce(l.qty * l.rate, 0) as value
        from goods_receipts r join grn_lines l on l.grn_id = r.id join items i on i.id = l.item_id join units u on u.id = i.unit_id
        where r.org_id = ${me.orgId} and r.source = 'donor' and r.received_on between ${p.from} and ${p.to}
        order by r.received_on, r.id, l.id`);
      const out: ReportRow[] = rows.map((r) => ({ date: dmy(r.day), mr: String(r.grn_no), donor: String(r.donor_name ?? ""), phone: r.donor_phone ? String(r.donor_phone) : "", pan: r.donor_pan ? String(r.donor_pan) : "", item: String(r.item), unit: String(r.unit), qty: q3(Number(r.qty)), value: m2(r.value) }));
      return {
        columns: [
          { key: "date", label: "Date", kind: "text" },
          { key: "mr", label: "MR no.", kind: "text" },
          { key: "donor", label: "Donor", kind: "text" },
          { key: "phone", label: "Phone", kind: "text" },
          { key: "pan", label: "PAN", kind: "text" },
          { key: "item", label: "Material", kind: "text" },
          { key: "unit", label: "Unit", kind: "text" },
          { key: "qty", label: "Quantity", kind: "qty" },
          { key: "value", label: "Value (₹)", kind: "money" },
        ],
        rows: out,
        totals: { date: `${new Set(out.map((r) => r.donor)).size} donors`, value: msum(out, "value") },
      };
    },
  },
  {
    key: "donations-money",
    group: "Accounts",
    title: "Donations received (money)",
    description: "Cash / bank donations with donor PAN — the list needed for 80G receipts and the annual donor statement (Form 10BD).",
    permission: "accounts.view",
    async run(me, p) {
      const rows = await q(sql`
        select v.voucher_date::text as day, v.voucher_no, v.party_name, v.party_pan, v.instrument_ref, l.credit - l.debit as amt
        from vouchers v join voucher_lines l on l.voucher_id = v.id join accounts a on a.id = l.account_id
        where v.org_id = ${me.orgId} and a.system_key = 'donations' and v.reversed_by_id is null and v.reverses_id is null
          and v.voucher_date between ${p.from} and ${p.to}
        order by v.voucher_date, v.id`);
      const out: ReportRow[] = rows.map((r) => ({ date: dmy(r.day), receipt: String(r.voucher_no), donor: String(r.party_name ?? ""), pan: r.party_pan ? String(r.party_pan) : "", mode: r.instrument_ref ? String(r.instrument_ref) : "Cash", amount: m2(r.amt) }));
      const noPan = out.filter((r) => !r.pan).length;
      return {
        columns: [
          { key: "date", label: "Date", kind: "text" },
          { key: "receipt", label: "Receipt no.", kind: "text" },
          { key: "donor", label: "Donor", kind: "text" },
          { key: "pan", label: "PAN", kind: "text" },
          { key: "mode", label: "Cheque / UPI ref", kind: "text" },
          { key: "amount", label: "Amount (₹)", kind: "money" },
        ],
        rows: out,
        totals: { date: `${out.length} receipts`, amount: msum(out, "amount") },
        notes: noPan ? [`${noPan} donation(s) without PAN — these can't be reported for 80G deduction.`] : [],
      };
    },
  },
];
REPORTS.push(...MORE_REPORTS);
// a trader's own reports come first in his list
REPORTS.unshift(...TRADE_REPORTS);

/** Is this report for this person's kind of business, and may their role see it? */
const visible = (me: Actor, r: ReportDef) => (r.kinds ?? ["temple"]).includes(businessKind(me.tenant.modules)) && me.permissions.has(r.permission);

export function reportCatalogue(me: Actor): ReportMeta[] {
  const trade = businessKind(me.tenant.modules) === "trade";
  return REPORTS.filter((r) => visible(me, r)).map(({ run: _run, kinds: _kinds, ...m }) => (trade && m.group === "Purchases & donations" ? { ...m, group: "Purchases" } : m)); // eslint-disable-line @typescript-eslint/no-unused-vars
}

export async function runReport(me: Actor, key: string, period: PeriodRange): Promise<ReportMeta & ReportTable & { period: PeriodRange; generatedAt: string; generatedBy: string }> {
  const def = REPORTS.find((r) => r.key === key);
  if (!def) throw new ApiError(404, "not_found", "Unknown report");
  if (!visible(me, def)) throw new ApiError(403, "forbidden", "Your role can't see this report");
  const { run: _run, kinds: _kinds, ...meta } = def; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...meta, ...(await def.run(me, period)), period, generatedAt: new Date().toISOString(), generatedBy: me.displayName };
}
