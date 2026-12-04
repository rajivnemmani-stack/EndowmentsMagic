import "server-only";
import { and, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { bomLines, boms, items, projectionLines, projectionSheets, stockMoves, units } from "@/db/schema";
import type { Actor } from "./auth";
import { todayIST, type PeriodRange } from "./dates";
import { listLots } from "./inventory";
import { isExpired, q3 } from "./inventory-math";
import type { Permission } from "./permissions";
import { ApiError } from "./repo";

/**
 * Report registry. Each report = metadata + a function returning a generic table, so the screen,
 * CSV export and print layout work for every report without report-specific UI.
 * Add a report: append to REPORTS. (At scale, move heavy ones to SQL views / materialised tables.)
 */

export interface ReportColumn {
  key: string;
  label: string;
  kind: "text" | "qty" | "pct";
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
  group: "Sales & production" | "Materials" | "Inventory";
  title: string;
  description: string;
  /** reports show only to roles that can see the underlying module */
  permission: Permission;
}
interface ReportDef extends ReportMeta {
  run: (me: Actor, p: PeriodRange) => Promise<ReportTable>;
}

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

/** Materials implied by a set of product quantities through each product's active BOM. */
async function explode(orgId: number, productQty: Map<number, number>) {
  const db = await getDb();
  const need = new Map<number, number>();
  if (!productQty.size) return need;
  const rows = await db
    .select({ itemId: boms.itemId, outputQty: boms.outputQty, componentId: bomLines.componentId, qty: bomLines.qty, wastage: bomLines.wastagePct })
    .from(boms)
    .innerJoin(bomLines, eq(bomLines.bomId, boms.id))
    .where(and(eq(boms.orgId, orgId), eq(boms.status, "active"), inArray(boms.itemId, [...productQty.keys()])));
  for (const r of rows) {
    const per = (Number(r.qty) * (1 + Number(r.wastage) / 100)) / Number(r.outputQty);
    need.set(r.componentId, (need.get(r.componentId) ?? 0) + per * (productQty.get(r.itemId) ?? 0));
  }
  return need;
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
      const its = (await itemsWithUnits(me.orgId)).filter((i) => i.type === "finished_good");
      const { rows } = await projections(me.orgId, p);
      const mv = await movesByType(me.orgId, p);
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
      const its = await itemsWithUnits(me.orgId);
      const { rows } = await projections(me.orgId, p);
      const productQty = new Map<number, number>();
      for (const r of rows) productQty.set(r.itemId, (productQty.get(r.itemId) ?? 0) + r.qty);
      const need = await explode(me.orgId, productQty);
      const today = todayIST();
      const lots = await listLots(me, {});
      const out = its
        .filter((it) => need.has(it.id))
        .map((it) => {
          const required = q3(need.get(it.id)!);
          const inStock = q3(lots.filter((l) => l.itemId === it.id && !isExpired(l.expiryDate, today)).reduce((s, l) => s + l.balance, 0));
          return { type: TYPE_LABEL[it.type], material: it.name, unit: it.unit, required, inStock, toBuy: q3(Math.max(0, required - inStock)) };
        });
      const db = await getDb();
      const withBom = new Set(
        (await db.select({ id: boms.itemId }).from(boms).where(and(eq(boms.orgId, me.orgId), eq(boms.status, "active")))).map((r) => r.id),
      );
      const missing = its.filter((it) => (productQty.get(it.id) ?? 0) > 0 && !withBom.has(it.id)).map((it) => it.name);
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
      const its = await itemsWithUnits(me.orgId);
      const mv = await movesByType(me.orgId, p);
      const produced = new Map<number, number>();
      for (const it of its.filter((i) => i.type === "finished_good")) {
        const v = mv.get(it.id, "production");
        if (v) produced.set(it.id, v);
      }
      const standard = await explode(me.orgId, produced);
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
    group: "Inventory",
    title: "Stock movement (opening → closing)",
    description: "Opening, in, out and closing stock for every item.",
    permission: "inventory.view",
    async run(me, p) {
      const db = await getDb();
      const its = await itemsWithUnits(me.orgId);
      const opening = await db
        .select({ itemId: stockMoves.itemId, qty: sql<string>`sum(${stockMoves.qty})` })
        .from(stockMoves)
        .where(and(eq(stockMoves.orgId, me.orgId), lt(stockMoves.moveDate, p.from)))
        .groupBy(stockMoves.itemId);
      const mv = await movesByType(me.orgId, p);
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
    group: "Inventory",
    title: "Expiry & wastage",
    description: "Stock written off as expired in the period, wastage % of stock brought in, and expired stock still on hand.",
    permission: "inventory.view",
    async run(me, p) {
      const its = await itemsWithUnits(me.orgId);
      const mv = await movesByType(me.orgId, p);
      const today = todayIST();
      const lots = await listLots(me, { expiredOnly: true });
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

export function reportCatalogue(me: Actor): ReportMeta[] {
  return REPORTS.filter((r) => me.permissions.has(r.permission)).map(({ run: _run, ...m }) => m); // eslint-disable-line @typescript-eslint/no-unused-vars
}

export async function runReport(me: Actor, key: string, period: PeriodRange): Promise<ReportMeta & ReportTable & { period: PeriodRange; generatedAt: string; generatedBy: string }> {
  const def = REPORTS.find((r) => r.key === key);
  if (!def) throw new ApiError(404, "not_found", "Unknown report");
  if (!me.permissions.has(def.permission)) throw new ApiError(403, "forbidden", "Your role can't see this report");
  const { run: _run, ...meta } = def; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { ...meta, ...(await def.run(me, period)), period, generatedAt: new Date().toISOString(), generatedBy: me.displayName };
}
