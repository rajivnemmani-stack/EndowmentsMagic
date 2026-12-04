import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Db } from "@/db";
import { bomLines, boms, items, stockLots, stockMoves } from "@/db/schema";
import type { Actor } from "./auth";
import { addDays, isDay, todayIST } from "./dates";
import { allocateFEFO, daysLeft, isExpired, q3, soonWindow, type LotBalance } from "./inventory-math";
import { ApiError } from "./repo";
import type { ItemType, LotDTO, MoveDTO, MoveType, ProductionPlanDTO, StockRowDTO } from "./types";

/**
 * Inventory service. Every change is a set of rows appended to stock_moves inside one transaction;
 * balances are always computed from the ledger. Outgoing stock is taken First-Expiry-First-Out.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const day = z.string().refine(isDay, "Use YYYY-MM-DD");
const qty = z.number().positive("Quantity must be more than 0").max(10_000_000);

export const ReceiveInput = z.object({
  itemId: z.number().int().positive(),
  qty,
  receivedOn: day,
  storageId: z.number().int().positive().nullish(),
  lotNo: z.string().trim().max(40).nullish(),
  /** override the shelf-life default (e.g. printed on the supplier's pack) */
  expiryDate: day.nullish(),
  note: z.string().trim().max(300).nullish(),
});
export const ProduceInput = z.object({
  itemId: z.number().int().positive(),
  qty,
  date: day,
  storageId: z.number().int().positive().nullish(),
  note: z.string().trim().max(300).nullish(),
});
export const IssueInput = z.object({
  itemId: z.number().int().positive(),
  qty,
  date: day,
  note: z.string().trim().max(300).nullish(),
});
export const AdjustInput = z.object({
  lotId: z.number().int().positive(),
  /** signed correction: −3 = 3 fewer than the books say */
  qty: z.number().refine((v) => v !== 0 && Math.abs(v) <= 10_000_000, "Enter a non-zero correction"),
  reason: z.string().trim().min(3, "Give a reason").max(300),
});
export const WriteOffInput = z.object({ lotIds: z.array(z.number().int().positive()).min(1).max(500), note: z.string().trim().max(300).nullish() });

const docNo = (prefix: string) => `${prefix}-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 36).toString(36).toUpperCase()}`;

async function getItem(db: Db | Tx, orgId: number, itemId: number) {
  const [it] = await db.select().from(items).where(and(eq(items.id, itemId), eq(items.orgId, orgId)));
  if (!it) throw new ApiError(404, "not_found", "Item not found");
  return it;
}

/** Balances of lots (with stock) for the given items. */
async function lotBalances(db: Db | Tx, orgId: number, itemIds: number[]) {
  if (!itemIds.length) return [];
  const bal = sql<string>`coalesce(sum(${stockMoves.qty}), 0)`;
  const rows = await db
    .select({ lot: stockLots, balance: bal })
    .from(stockLots)
    .leftJoin(stockMoves, eq(stockMoves.lotId, stockLots.id))
    .where(and(eq(stockLots.orgId, orgId), inArray(stockLots.itemId, itemIds)))
    .groupBy(stockLots.id)
    .having(sql`${bal} <> 0`);
  return rows.map((r) => ({ ...r.lot, balance: Number(r.balance) }));
}

const toLotBalance = (l: { id: number; balance: number; expiryDate: string | null; receivedOn: string }): LotBalance => ({
  lotId: l.id,
  balance: l.balance,
  expiryDate: l.expiryDate,
  receivedOn: l.receivedOn,
});

/** Serialise concurrent stock changes per item (no-op cost on PGlite; real row locks on Postgres). */
async function lockItems(tx: Tx, itemIds: number[]) {
  if (itemIds.length) await tx.select({ id: items.id }).from(items).where(inArray(items.id, itemIds)).for("update");
}

async function newLot(
  tx: Tx,
  me: Actor,
  it: typeof items.$inferSelect,
  o: { receivedOn: string; storageId?: number | null; lotNo?: string | null; expiryDate?: string | null },
) {
  const expiry = o.expiryDate ?? (it.shelfLifeDays !== null ? addDays(o.receivedOn, it.shelfLifeDays) : null);
  if (expiry && expiry < o.receivedOn) throw new ApiError(422, "bad_expiry", "Expiry can't be before the receipt date");
  let lotNo = o.lotNo?.trim();
  if (!lotNo) {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)` }).from(stockLots).where(and(eq(stockLots.itemId, it.id), eq(stockLots.receivedOn, o.receivedOn)));
    lotNo = `${(it.code ?? `I${it.id}`).toUpperCase()}-${o.receivedOn.replaceAll("-", "").slice(2)}-${Number(n) + 1}`;
  }
  try {
    const [lot] = await tx
      .insert(stockLots)
      .values({ orgId: me.orgId, itemId: it.id, storageId: o.storageId ?? it.storageId, lotNo, receivedOn: o.receivedOn, expiryDate: expiry, createdBy: me.username })
      .returning();
    return lot;
  } catch (e) {
    if (/lots_item_lot_uq/.test(String((e as { cause?: { message?: string } })?.cause?.message ?? e)))
      throw new ApiError(409, "duplicate_lot", `Lot ${lotNo} already exists for this item`);
    throw e;
  }
}

function notFuture(d: string) {
  if (d > todayIST()) throw new ApiError(422, "future_date", "The date can't be in the future");
}

// ---------------- queries ----------------

export async function stockOverview(me: Actor, type: ItemType): Promise<StockRowDTO[]> {
  const db = await getDb();
  const today = todayIST();
  const its = await db.select().from(items).where(and(eq(items.orgId, me.orgId), eq(items.itemType, type)));
  const lots = await lotBalances(db, me.orgId, its.map((i) => i.id));
  return its.map((it) => {
    const mine = lots.filter((l) => l.itemId === it.id && l.balance > 0);
    const win = soonWindow(it.shelfLifeDays);
    let onHand = 0, soon = 0, expired = 0;
    let next: string | null = null;
    for (const l of mine) {
      if (isExpired(l.expiryDate, today)) expired += l.balance;
      else {
        onHand += l.balance;
        const left = daysLeft(l.expiryDate, today);
        if (left !== null && left < win) soon += l.balance;
        if (l.expiryDate && (!next || l.expiryDate < next)) next = l.expiryDate;
      }
    }
    return { itemId: it.id, onHand: q3(onHand), expiringSoon: q3(soon), expired: q3(expired), lotCount: mine.length, nextExpiry: next };
  });
}

/** Lots with stock. `expiredOnly` = the expired-stock screen (all item types). */
export async function listLots(me: Actor, o: { itemId?: number; expiredOnly?: boolean }): Promise<LotDTO[]> {
  const db = await getDb();
  const ids = o.itemId
    ? [o.itemId]
    : (await db.select({ id: items.id }).from(items).where(eq(items.orgId, me.orgId))).map((r) => r.id);
  const today = todayIST();
  return (await lotBalances(db, me.orgId, ids))
    .filter((l) => l.balance > 0 && (!o.expiredOnly || isExpired(l.expiryDate, today)))
    .sort((a, b) => (a.expiryDate ?? "9999").localeCompare(b.expiryDate ?? "9999") || a.id - b.id)
    .map((l) => ({ lotId: l.id, itemId: l.itemId, lotNo: l.lotNo, storageId: l.storageId, receivedOn: l.receivedOn, expiryDate: l.expiryDate, balance: q3(l.balance) }));
}

export async function listMoves(me: Actor, o: { itemId?: number; type?: ItemType; from?: string; to?: string; limit?: number }): Promise<MoveDTO[]> {
  const db = await getDb();
  const rows = await db
    .select({ m: stockMoves, lotNo: stockLots.lotNo })
    .from(stockMoves)
    .innerJoin(stockLots, eq(stockLots.id, stockMoves.lotId))
    .innerJoin(items, eq(items.id, stockMoves.itemId))
    .where(
      and(
        eq(stockMoves.orgId, me.orgId),
        o.itemId ? eq(stockMoves.itemId, o.itemId) : undefined,
        o.type ? eq(items.itemType, o.type) : undefined,
        o.from ? gte(stockMoves.moveDate, o.from) : undefined,
        o.to ? lte(stockMoves.moveDate, o.to) : undefined,
      ),
    )
    .orderBy(desc(stockMoves.moveDate), desc(stockMoves.id))
    .limit(Math.min(o.limit ?? 200, 1000));
  return rows.map(({ m, lotNo }) => ({
    id: m.id,
    date: m.moveDate,
    type: m.type,
    itemId: m.itemId,
    lotNo,
    qty: Number(m.qty),
    docNo: m.docNo,
    note: m.note,
    createdBy: m.createdBy,
  }));
}

// ---------------- movements ----------------

async function insertMoves(
  tx: Tx,
  me: Actor,
  rows: { lotId: number; itemId: number; type: MoveType; qty: number; date: string; doc: string; note?: string | null; bomId?: number | null }[],
) {
  if (!rows.length) return;
  await tx.insert(stockMoves).values(
    rows.map((r) => ({
      orgId: me.orgId,
      lotId: r.lotId,
      itemId: r.itemId,
      type: r.type,
      qty: String(q3(r.qty)),
      moveDate: r.date,
      docNo: r.doc,
      note: r.note ?? null,
      bomId: r.bomId ?? null,
      createdBy: me.username,
    })),
  );
}

/** Stock in: purchase/receipt of materials, or opening stock of anything. */
export async function receive(me: Actor, input: z.infer<typeof ReceiveInput>): Promise<{ docNo: string; lotNo: string }> {
  notFuture(input.receivedOn);
  const db = await getDb();
  return db.transaction(async (tx) => {
    const it = await getItem(tx, me.orgId, input.itemId);
    if (!it.active) throw new ApiError(422, "inactive", `${it.name} is inactive`);
    const lot = await newLot(tx, me, it, input);
    const doc = docNo("RCV");
    await insertMoves(tx, me, [{ lotId: lot.id, itemId: it.id, type: "receipt", qty: input.qty, date: input.receivedOn, doc, note: input.note }]);
    return { docNo: doc, lotNo: lot.lotNo };
  });
}

/** What a production run needs, and whether the stock covers it (used for the preview and the commit). */
async function planProduction(db: Db | Tx, me: Actor, itemId: number, qtyToMake: number, date: string): Promise<ProductionPlanDTO & { alloc: Map<number, { lotId: number; qty: number }[]> }> {
  const product = await getItem(db, me.orgId, itemId);
  if (product.itemType !== "finished_good") throw new ApiError(422, "not_product", "Only finished goods are produced");
  const [bom] = await db.select().from(boms).where(and(eq(boms.itemId, itemId), eq(boms.status, "active")));
  if (!bom) return { itemId, qty: qtyToMake, bom: null, lines: [], ok: false, alloc: new Map() };
  const lines = await db.select().from(bomLines).where(eq(bomLines.bomId, bom.id)).orderBy(asc(bomLines.position));
  const lots = await lotBalances(db, me.orgId, lines.map((l) => l.componentId));
  const out = new Map<number, { lotId: number; qty: number }[]>();
  const planLines = lines.map((l) => {
    const required = q3((Number(l.qty) * (1 + Number(l.wastagePct) / 100) * qtyToMake) / Number(bom.outputQty));
    const own = lots.filter((x) => x.itemId === l.componentId).map(toLotBalance);
    const available = q3(own.filter((x) => !isExpired(x.expiryDate, date)).reduce((s, x) => s + x.balance, 0));
    const { allocations, shortage } = allocateFEFO(own, required, date);
    out.set(l.componentId, allocations);
    return { componentId: l.componentId, required, available, shortage };
  });
  return {
    itemId,
    qty: qtyToMake,
    bom: { id: bom.id, version: bom.version, outputQty: Number(bom.outputQty) },
    lines: planLines,
    ok: planLines.every((l) => l.shortage === 0),
    alloc: out,
  };
}

export async function previewProduction(me: Actor, input: z.infer<typeof ProduceInput>): Promise<ProductionPlanDTO> {
  const db = await getDb();
  const { alloc: _alloc, ...plan } = await planProduction(db, me, input.itemId, input.qty, input.date); // eslint-disable-line @typescript-eslint/no-unused-vars
  return plan;
}

/** Record a production run: +finished good (new lot), −materials per the active BOM (FEFO). */
export async function produce(me: Actor, input: z.infer<typeof ProduceInput>): Promise<{ docNo: string; lotNo: string }> {
  notFuture(input.date);
  const db = await getDb();
  return db.transaction(async (tx) => {
    const product = await getItem(tx, me.orgId, input.itemId);
    const [bom] = await tx.select().from(boms).where(and(eq(boms.itemId, product.id), eq(boms.status, "active")));
    const comps = bom ? (await tx.select().from(bomLines).where(eq(bomLines.bomId, bom.id))).map((l) => l.componentId) : [];
    await lockItems(tx, [product.id, ...comps]);
    const plan = await planProduction(tx, me, input.itemId, input.qty, input.date);
    if (!plan.bom) throw new ApiError(422, "no_bom", `${product.name} has no active bill of materials`);
    if (!plan.ok) {
      const short = await tx.select({ id: items.id, name: items.name }).from(items).where(inArray(items.id, plan.lines.filter((l) => l.shortage > 0).map((l) => l.componentId)));
      throw new ApiError(422, "shortage", `Not enough stock: ${plan.lines.filter((l) => l.shortage > 0).map((l) => `${short.find((s) => s.id === l.componentId)?.name} (short ${l.shortage})`).join(", ")}`);
    }
    const lot = await newLot(tx, me, product, { receivedOn: input.date, storageId: input.storageId });
    const doc = docNo("PRD");
    await insertMoves(tx, me, [
      { lotId: lot.id, itemId: product.id, type: "production", qty: input.qty, date: input.date, doc, note: input.note, bomId: plan.bom.id },
      ...[...plan.alloc.entries()].flatMap(([componentId, allocs]) =>
        allocs.map((a) => ({ lotId: a.lotId, itemId: componentId, type: "consumption" as const, qty: -a.qty, date: input.date, doc, bomId: plan.bom!.id })),
      ),
    ]);
    return { docNo: doc, lotNo: lot.lotNo };
  });
}

/** Stock out (sold / distributed / issued), First-Expiry-First-Out. */
export async function issue(me: Actor, input: z.infer<typeof IssueInput>): Promise<{ docNo: string }> {
  notFuture(input.date);
  const db = await getDb();
  return db.transaction(async (tx) => {
    const it = await getItem(tx, me.orgId, input.itemId);
    await lockItems(tx, [it.id]);
    const lots = (await lotBalances(tx, me.orgId, [it.id])).map(toLotBalance);
    const { allocations, shortage } = allocateFEFO(lots, input.qty, input.date);
    if (shortage > 0) throw new ApiError(422, "shortage", `Only ${q3(input.qty - shortage)} usable in stock for ${it.name}`);
    const doc = docNo("ISS");
    await insertMoves(tx, me, allocations.map((a) => ({ lotId: a.lotId, itemId: it.id, type: "issue" as const, qty: -a.qty, date: input.date, doc, note: input.note })));
    return { docNo: doc };
  });
}

/** Correction after a physical count. Can't take a lot below zero. */
export async function adjust(me: Actor, input: z.infer<typeof AdjustInput>): Promise<{ docNo: string }> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [lot] = await tx.select().from(stockLots).where(and(eq(stockLots.id, input.lotId), eq(stockLots.orgId, me.orgId)));
    if (!lot) throw new ApiError(404, "not_found", "Lot not found");
    await lockItems(tx, [lot.itemId]);
    const bal = (await lotBalances(tx, me.orgId, [lot.itemId])).find((l) => l.id === lot.id)?.balance ?? 0;
    if (bal + input.qty < 0) throw new ApiError(422, "negative", `Lot ${lot.lotNo} has only ${q3(bal)}`);
    const doc = docNo("ADJ");
    await insertMoves(tx, me, [{ lotId: lot.id, itemId: lot.itemId, type: "adjustment", qty: input.qty, date: todayIST(), doc, note: input.reason }]);
    return { docNo: doc };
  });
}

/** Dispose of expired lots (whole remaining balance). The lots stay on record with zero stock. */
export async function writeOffExpired(me: Actor, input: z.infer<typeof WriteOffInput>): Promise<{ docNo: string; count: number }> {
  const db = await getDb();
  const today = todayIST();
  return db.transaction(async (tx) => {
    const lots = await tx.select().from(stockLots).where(and(eq(stockLots.orgId, me.orgId), inArray(stockLots.id, input.lotIds)));
    await lockItems(tx, [...new Set(lots.map((l) => l.itemId))]);
    const balances = await lotBalances(tx, me.orgId, [...new Set(lots.map((l) => l.itemId))]);
    const doc = docNo("EXP");
    const rows = lots.map((lot) => {
      if (!isExpired(lot.expiryDate, today)) throw new ApiError(422, "not_expired", `Lot ${lot.lotNo} hasn't expired`);
      const bal = balances.find((b) => b.id === lot.id)?.balance ?? 0;
      return { lotId: lot.id, itemId: lot.itemId, type: "expiry_writeoff" as const, qty: -bal, date: today, doc, note: input.note };
    }).filter((r) => r.qty < 0);
    await insertMoves(tx, me, rows);
    return { docNo: doc, count: rows.length };
  });
}
