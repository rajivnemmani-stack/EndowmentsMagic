import "server-only";
import { and, desc, eq, gte, inArray, like, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { activeRecipes, materialsFor } from "@/modules/bom";
import { getItem, itemFacts, itemNames, lockItems, type ItemType } from "@/modules/catalog";
import { publish } from "@/modules/events";
import type { Actor } from "@/modules/identity";
import { businessKind } from "@/modules/identity/client";
import { addDays, q3, r2, type StockValue, todayIST } from "@/modules/platform/client";
import { ApiError, assertNotFuture, day, type Executor, getDb, nextDocNo, stockQty as qty, type Tx } from "@/modules/platform";
import { allocateFEFO, daysLeft, isExpired, soonWindow, type LotBalance } from "./inventory-math";
import { stockLots, stockMoves } from "./schema";
import type { LotDTO, MoveDTO, MoveType, ProductionPlanDTO, StockRowDTO } from "./types";

/**
 * Inventory: batches (lots) with expiry and unit cost, and an append-only movement ledger.
 * Balances are always computed from the ledger; outgoing stock is First-Expiry-First-Out.
 * Every change runs in the caller's transaction (see atomicOnce), so it commits with its
 * idempotency key and with the accounting entries its events cause.
 */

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
  /** batch number (blank = automatic, e.g. LAD-261204-1) */
  lotNo: z.string().trim().max(40).nullish(),
  /** best-before date of this batch (blank = production date + the product's shelf life) */
  expiryDate: day.nullish(),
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


// ---------------- internals ----------------

type Lot = typeof stockLots.$inferSelect & { balance: number };

/** Balances of lots (with stock) for the given items. */
async function lotBalances(db: Executor, orgId: number, itemIds: number[]): Promise<Lot[]> {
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

const toLotBalance = (l: Lot): LotBalance => ({ lotId: l.id, balance: l.balance, expiryDate: l.expiryDate, receivedOn: l.receivedOn });

type Move = { lotId: number; itemId: number; type: MoveType; qty: number; date: string; doc: string; note?: string | null; bomId?: number | null };

async function insertMoves(tx: Tx, me: Actor, rows: Move[]) {
  if (!rows.length) return;
  await tx.insert(stockMoves).values(
    rows.map((r) => ({ orgId: me.orgId, lotId: r.lotId, itemId: r.itemId, type: r.type, qty: String(q3(r.qty)), moveDate: r.date, docNo: r.doc, note: r.note ?? null, bomId: r.bomId ?? null, createdBy: me.username })),
  );
}

/** Value of the materials a document took out (+) or brought back (−), at each batch's cost. */
async function materialValue(tx: Tx, orgId: number, doc: string): Promise<StockValue> {
  const byItem = await tx
    .select({ itemId: stockMoves.itemId, value: sql<string>`coalesce(sum(-${stockMoves.qty} * ${stockLots.unitCost}), 0)` })
    .from(stockMoves)
    .innerJoin(stockLots, eq(stockLots.id, stockMoves.lotId))
    .where(and(eq(stockMoves.orgId, orgId), eq(stockMoves.docNo, doc)))
    .groupBy(stockMoves.itemId);
  const typeOf = new Map((await itemFacts(tx, orgId, { ids: byItem.map((r) => r.itemId) })).map((i) => [i.id, i.type]));
  const of = (t: ItemType) => r2(byItem.filter((r) => typeOf.get(r.itemId) === t).reduce((s, r) => s + Number(r.value), 0));
  // finished goods have a cost only when they were bought (made ones are valued at nothing)
  return { raw: of("raw_material"), packing: of("packing_material"), goods: of("finished_good") };
}

type OutReason = "production" | "issue" | "sale" | "expiry" | "count";

async function publishMaterialsOut(tx: Tx, me: Actor, doc: string, date: string, reason: OutReason) {
  const value = await materialValue(tx, me.orgId, doc);
  if (value.raw || value.packing || value.goods) await publish(tx, me, { type: "inventory.materials_out", date, ref: doc, reason, value });
}

/** FEFO allocation for several items at once; reports shortages instead of failing. */
async function allocate(db: Executor, orgId: number, lines: { itemId: number; qty: number }[], date: string) {
  const lots = await lotBalances(db, orgId, lines.map((l) => l.itemId));
  return lines.map((l) => {
    const { allocations, shortage } = allocateFEFO(lots.filter((x) => x.itemId === l.itemId).map(toLotBalance), l.qty, date);
    return { itemId: l.itemId, wanted: l.qty, available: q3(l.qty - shortage), allocations };
  });
}

const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * "Only 976 pcs of Rose water 500 ml in stock (the bill has 2000)." For a bill it also says how to
 * fix it, product by product: stock that came in after the bill's date means opening stock is
 * missing; otherwise it simply isn't there. One sentence per part, so each can be translated.
 */
async function shortageError(db: Executor, orgId: number, short: { itemId: number; wanted: number; available: number }[], hint: string | "bill", date: string, canBuy = true) {
  const facts = new Map((await itemFacts(db, orgId, { ids: short.map((s) => s.itemId) })).map((f) => [f.id, f]));
  const bill = hint === "bill";
  const past = date < todayIST();
  const day = dayLabel(date);
  const lines = short.map((s) => {
    const f = facts.get(s.itemId);
    const name = f?.name ?? "";
    if (s.available <= 0) return past ? `No ${name} in stock on ${day}.` : `No ${name} in stock.`;
    const has = `${formatQty(s.available)} ${f?.unit ?? ""}`;
    const want = formatQty(s.wanted);
    if (bill) return past ? `Only ${has} of ${name} in stock on ${day} (the bill has ${want}).` : `Only ${has} of ${name} in stock (the bill has ${want}).`;
    return past ? `Only ${has} of ${name} in stock on ${day} (needed ${want}).` : `Only ${has} of ${name} in stock (needed ${want}).`;
  });
  const tips: string[] = [];
  if (bill) {
    // which of them are here today: for those, the stock he had back then was never entered
    const now = past ? await allocate(db, orgId, short.map((s) => ({ itemId: s.itemId, qty: s.wanted })), todayIST()) : [];
    const cameLater = short.filter((s) => now.find((n) => n.itemId === s.itemId && n.available >= n.wanted));
    // staff don't enter stock: they ask the owner
    if (cameLater.length) tips.push(canBuy ? `If you already had it on ${day}, add it under Stock → Opening stock, dated ${day} or earlier.` : `If it was there on ${day}, ask the owner to add it as opening stock.`);
    if (cameLater.length < short.length) tips.push(canBuy ? "Lower the quantity, or first add what you bought under Purchases → Stock bought." : "Lower the quantity, or ask the owner to add what was bought.");
  } else if (hint) tips.push(hint);
  return new ApiError(422, "shortage", [...lines, ...tips].join(" "));
}

const formatQty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

async function newLot(
  tx: Tx,
  me: Actor,
  it: Awaited<ReturnType<typeof getItem>>,
  o: { receivedOn: string; storageId?: number | null; lotNo?: string | null; expiryDate?: string | null; unitCost?: number | null },
) {
  const expiry = o.expiryDate ?? (it.shelfLifeDays !== null ? addDays(o.receivedOn, it.shelfLifeDays) : null);
  if (expiry && expiry < o.receivedOn) throw new ApiError(422, "bad_expiry", "Expiry can't be before the receipt date");
  // a temple's prasadam: every batch carries its own expiry date (food safety, FEFO selling).
  // A trader's goods (samidha, putta matti) often never expire: no shelf life means no expiry.
  if (!expiry && it.itemType === "finished_good" && businessKind(me.tenant.modules) === "temple")
    throw new ApiError(422, "expiry_required", `Enter the expiry (best-before) date of this ${it.name} batch — or set its shelf life in Masters`);
  let lotNo = o.lotNo?.trim();
  if (!lotNo) {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)` }).from(stockLots).where(and(eq(stockLots.itemId, it.id), eq(stockLots.receivedOn, o.receivedOn)));
    // e.g. LADD-261204-1 (item code, else the first letters of its name)
    const prefix = it.code || it.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 4) || `I${it.id}`;
    lotNo = `${prefix.toUpperCase()}-${o.receivedOn.replaceAll("-", "").slice(2)}-${Number(n) + 1}`;
  }
  try {
    const [lot] = await tx
      .insert(stockLots)
      .values({ orgId: me.orgId, itemId: it.id, storageId: o.storageId ?? it.storageId, lotNo, receivedOn: o.receivedOn, expiryDate: expiry, unitCost: o.unitCost != null ? String(o.unitCost) : null, createdBy: me.username })
      .returning();
    return lot;
  } catch (e) {
    if (/lots_item_lot_uq/.test(String((e as { cause?: { message?: string } })?.cause?.message ?? e)))
      throw new ApiError(409, "duplicate_lot", `Lot ${lotNo} already exists for this item`);
    throw e;
  }
}

// ---------------- API for other modules (sales, procurement) ----------------

/** Stock in as a new batch (bought, donated, opening stock). */
export async function stockIn(
  tx: Tx,
  me: Actor,
  input: { itemId: number; qty: number; date: string; doc: string; note?: string | null; lotNo?: string | null; expiryDate?: string | null; storageId?: number | null; unitCost?: number | null },
): Promise<{ lotId: number; lotNo: string }> {
  assertNotFuture(input.date);
  const it = await getItem(tx, me.orgId, input.itemId);
  if (!it.active) throw new ApiError(422, "inactive", `${it.name} is inactive`);
  await lockItems(tx, [it.id]);
  const lot = await newLot(tx, me, it, { receivedOn: input.date, storageId: input.storageId, lotNo: input.lotNo, expiryDate: input.expiryDate, unitCost: input.unitCost });
  await insertMoves(tx, me, [{ lotId: lot.id, itemId: it.id, type: "receipt", qty: input.qty, date: input.date, doc: input.doc, note: input.note }]);
  await coverShort(tx, me, [it.id], input.date);
  return { lotId: lot.id, lotNo: lot.lotNo };
}

/**
 * Stock that arrives (bought, put back, counted up) first covers what was sold before it was
 * entered (a shop that billed more than the app knew of): each short batch is filled from the
 * usable batches, earliest expiry first. The goods were costed at the expected cost when sold;
 * the difference to what they really cost goes to the cost of goods.
 *
 * Each fill is its own document, "CV-<short batch>-<n>" (one per batch it comes from), so it can be
 * undone exactly when the bill that sold short is cancelled (uncoverShort).
 */
async function coverShort(tx: Tx, me: Actor, itemIds: number[], date: string) {
  const ids = [...new Set(itemIds)];
  if (!ids.length) return;
  const lots = await lotBalances(tx, me.orgId, ids);
  for (const itemId of ids) {
    const short = lots.filter((l) => l.itemId === itemId && l.balance < 0).sort((a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.id - b.id);
    if (!short.length) continue;
    const usable = lots
      .filter((l) => l.itemId === itemId && l.balance > 0)
      .sort((a, b) => (a.expiryDate ?? "9999").localeCompare(b.expiryDate ?? "9999") || a.receivedOn.localeCompare(b.receivedOn) || a.id - b.id);
    for (const s of short) {
      let need = q3(-s.balance);
      const [{ n }] = await tx
        .select({ n: sql<number>`count(distinct ${stockMoves.docNo})` })
        .from(stockMoves)
        .where(and(eq(stockMoves.orgId, me.orgId), like(stockMoves.docNo, `CV-${s.id}-%`), sql`${stockMoves.docNo} not like '%-U'`));
      let next = Number(n) + 1;
      // one fill per batch it comes from, dated the day both were there; goods already expired that day can't fill it
      for (const u of usable) {
        if (need <= 0) break;
        if (u.balance <= 0) continue;
        const when = [date, s.receivedOn, u.receivedOn].sort().at(-1)!;
        if (isExpired(u.expiryDate, when)) continue;
        const x = q3(Math.min(need, u.balance));
        u.balance = q3(u.balance - x);
        need = q3(need - x);
        const doc = `CV-${s.id}-${next++}`;
        await insertMoves(tx, me, [
          { lotId: u.id, itemId, type: "adjustment", qty: -x, date: when, doc, note: "Covers stock sold before it was entered" },
          { lotId: s.id, itemId, type: "adjustment", qty: x, date: when, doc, note: "Covered by stock that came in" },
        ]);
        await publishMaterialsOut(tx, me, doc, when, "sale");
      }
    }
  }
}

/** Undo the fills of the short batches a document made (its bill is being cancelled). */
async function uncoverShort(tx: Tx, me: Actor, doc: string, date: string) {
  const shortLots = (await tx.select({ id: stockLots.id }).from(stockLots).where(and(eq(stockLots.orgId, me.orgId), eq(stockLots.lotNo, `SHORT-${doc}`.slice(0, 40))))).map((l) => l.id);
  for (const lotId of shortLots) {
    const docs = (await tx.selectDistinct({ doc: stockMoves.docNo }).from(stockMoves).where(and(eq(stockMoves.orgId, me.orgId), eq(stockMoves.lotId, lotId), like(stockMoves.docNo, `CV-${lotId}-%`)))).map((d) => d.doc);
    for (const d of docs.filter((x) => !x.endsWith("-U") && !docs.includes(`${x}-U`))) await reverseCover(tx, me, d, date, "Bill cancelled: back to the batch it came from");
  }
}

/** Undo one fill (CV-...): the goods go back to the batch they came from, and its cost difference is reversed. */
async function reverseCover(tx: Tx, me: Actor, doc: string, date: string, note: string) {
  const moves = await tx.select().from(stockMoves).where(and(eq(stockMoves.orgId, me.orgId), eq(stockMoves.docNo, doc)));
  const undo = `${doc}-U`;
  await insertMoves(tx, me, moves.map((m) => ({ lotId: m.lotId, itemId: m.itemId, type: "adjustment" as const, qty: -Number(m.qty), date, doc: undo, note })));
  await publishMaterialsOut(tx, me, undo, date, "sale");
}

/** Usable (unexpired) stock that could cover each line on a date — nothing is changed. */
export async function availability(db: Executor, orgId: number, lines: { itemId: number; qty: number }[], date: string) {
  return (await allocate(db, orgId, lines, date)).map(({ allocations: _a, ...r }) => r); // eslint-disable-line @typescript-eslint/no-unused-vars
}

/** Usable stock per item today. */
export async function usableStock(db: Executor, orgId: number, itemIds: number[]): Promise<Map<number, number>> {
  const today = todayIST();
  const out = new Map<number, number>();
  // a short batch (sold before it was entered) counts against it
  for (const l of await lotBalances(db, orgId, itemIds)) if (l.balance < 0 || !isExpired(l.expiryDate, today)) out.set(l.itemId, q3((out.get(l.itemId) ?? 0) + l.balance));
  return out;
}

/** Take stock out FEFO for several items under one document (e.g. a day's sales). All or nothing. */
export async function stockOut(
  tx: Tx,
  me: Actor,
  input: { lines: { itemId: number; qty: number }[]; date: string; doc: string; note: string; shortageHint?: string | "bill"; reason?: "issue" | "sale"; allowShort?: boolean },
): Promise<{ short: { itemId: number; name: string; unit: string; had: number; wanted: number }[] }> {
  assertNotFuture(input.date);
  await lockItems(tx, input.lines.map((l) => l.itemId));
  const plan = await allocate(tx, me.orgId, input.lines, input.date);
  const short = plan.filter((p) => p.available < p.wanted);
  // in a shop, staff (who don't enter stock) are told to ask the owner
  const canBuy = businessKind(me.tenant.modules) !== "trade" || me.permissions.has("purchases.receive");
  if (short.length && !input.allowShort) throw await shortageError(tx, me.orgId, short, input.shortageHint ?? "", input.date, canBuy);
  await insertMoves(tx, me, plan.flatMap((p) => p.allocations.map((a) => ({ lotId: a.lotId, itemId: p.itemId, type: "issue" as const, qty: -a.qty, date: input.date, doc: input.doc, note: input.note }))));
  // sold more than the app knew of (a shop that doesn't always know its stock): the rest comes out
  // of a short batch at the expected cost, so profit stays right; stock shows below zero until what
  // was bought is entered (which then fills it, see coverShortSales)
  const out: { itemId: number; name: string; unit: string; had: number; wanted: number }[] = [];
  for (const p of short) {
    const it = await getItem(tx, me.orgId, p.itemId);
    const facts = (await itemFacts(tx, me.orgId, { ids: [p.itemId] }))[0];
    const lot = await newLot(tx, me, it, { receivedOn: input.date, lotNo: `SHORT-${input.doc}`.slice(0, 40), unitCost: await expectedCost(tx, me.orgId, p.itemId, it.purchasePrice) });
    await insertMoves(tx, me, [{ lotId: lot.id, itemId: p.itemId, type: "issue", qty: -q3(p.wanted - p.available), date: input.date, doc: input.doc, note: `${input.note} (more than was in stock)` }]);
    out.push({ itemId: p.itemId, name: it.name, unit: facts?.unit ?? "", had: p.available, wanted: p.wanted });
  }
  await publishMaterialsOut(tx, me, input.doc, input.date, input.reason ?? "issue");
  // a back-dated bill can be short on its day while later stock is already here: that fills it now
  if (out.length) await coverShort(tx, me, out.map((o) => o.itemId), todayIST());
  return { short: out };
}

/** What one unit is expected to cost: its cost price, else what the last batch cost, else nothing. */
async function expectedCost(db: Executor, orgId: number, itemId: number, purchasePrice: string | null): Promise<number> {
  if (purchasePrice !== null) return Number(purchasePrice);
  const [last] = await db
    .select({ cost: stockLots.unitCost })
    .from(stockLots)
    .where(and(eq(stockLots.orgId, orgId), eq(stockLots.itemId, itemId), sql`${stockLots.unitCost} is not null`))
    .orderBy(desc(stockLots.receivedOn), desc(stockLots.id))
    .limit(1);
  return last ? Number(last.cost) : 0;
}

/** Undo what a document (and any earlier put-backs of it) did, as a new document `${doc}-R<n>`. */
export async function putBack(tx: Tx, me: Actor, input: { doc: string; attempt: number; date: string; note: string; reason?: "issue" | "sale" }) {
  const net = await tx
    .select({ lotId: stockMoves.lotId, itemId: stockMoves.itemId, qty: sql<string>`sum(${stockMoves.qty})` })
    .from(stockMoves)
    .where(and(eq(stockMoves.orgId, me.orgId), or(eq(stockMoves.docNo, input.doc), like(stockMoves.docNo, `${input.doc}-R%`))))
    .groupBy(stockMoves.lotId, stockMoves.itemId);
  const items = [...new Set(net.map((r) => r.itemId))];
  await lockItems(tx, items);
  // what was sold short and later filled goes back to the batch that filled it, at its own cost
  await uncoverShort(tx, me, input.doc, input.date);
  const doc = `${input.doc}-R${input.attempt}`;
  await insertMoves(tx, me, net.filter((r) => Number(r.qty) !== 0).map((r) => ({ lotId: r.lotId, itemId: r.itemId, type: "issue" as const, qty: -Number(r.qty), date: input.date, doc, note: input.note })));
  await publishMaterialsOut(tx, me, doc, input.date, input.reason ?? "issue");
  // stock put back fills anything else sold short
  await coverShort(tx, me, items, input.date);
}

/** Any stock movement of these items with decimals? (see catalog FractionalQuantityCheck) */
export async function hasFractionalStock(db: Executor, orgId: number, itemIds: number[]): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(stockMoves)
    .where(and(eq(stockMoves.orgId, orgId), inArray(stockMoves.itemId, itemIds), sql`${stockMoves.qty} <> trunc(${stockMoves.qty})`));
  return Number(r.n) > 0;
}

// ---------------- operations (Inventory screen) ----------------

export const OpeningStockInput = z.object({
  /** the day the business had this stock (sales from before it can't use it) */
  date: day,
  lines: z
    .array(z.object({ itemId: z.number().int().positive(), qty, unitCost: z.number().min(0, "Cost can't be negative").max(10_000_000) }))
    .min(1, "Enter the stock of at least one product")
    .max(500),
});

/**
 * Stock a business already had when it started using the app, product by product, at what it
 * cost: sales from it then carry that cost, so profit is right. It goes into the books against the
 * opening balance (it was neither bought now nor owed to anyone).
 */
export async function addOpeningStock(tx: Tx, me: Actor, input: z.infer<typeof OpeningStockInput>): Promise<{ docNo: string; products: number; value: number }> {
  const ids = input.lines.map((l) => l.itemId);
  if (new Set(ids).size !== ids.length) throw new ApiError(422, "duplicate", "A product appears twice");
  const types = new Map((await itemFacts(tx, me.orgId, { ids })).map((f) => [f.id, f.type]));
  if (types.size !== ids.length) throw new ApiError(404, "not_found", "Product not found");
  const doc = await nextDocNo(tx, me.orgId, "OPN", input.date);
  const value: StockValue = { raw: 0, packing: 0, goods: 0 };
  for (const l of input.lines) {
    await stockIn(tx, me, { itemId: l.itemId, qty: l.qty, date: input.date, doc, note: "Opening stock", unitCost: l.unitCost });
    const key = { raw_material: "raw", packing_material: "packing", finished_good: "goods" }[types.get(l.itemId)!] as keyof StockValue;
    value[key] = r2(value[key] + l.qty * l.unitCost);
  }
  await publish(tx, me, { type: "inventory.opening_stock", date: input.date, ref: doc, value });
  return { docNo: doc, products: input.lines.length, value: r2(value.raw + value.packing + value.goods) };
}

/** Opening stock entered so far, newest first: what it was and whether it can still be undone. */
export async function listOpeningStock(orgId: number): Promise<{ docNo: string; date: string; products: string[]; value: number; undone: boolean; canUndo: boolean; filledShort: boolean }[]> {
  const db = await getDb();
  const rows = await db
    .select({ docNo: stockMoves.docNo, lotId: stockMoves.lotId, itemId: stockMoves.itemId, date: stockMoves.moveDate, qty: stockMoves.qty, cost: stockLots.unitCost })
    .from(stockMoves)
    .innerJoin(stockLots, eq(stockLots.id, stockMoves.lotId))
    .where(and(eq(stockMoves.orgId, orgId), like(stockMoves.docNo, "OPN-%")));
  const lotIds = [...new Set(rows.map((r) => r.lotId))];
  // a lot is "used" once anything other than its opening entry (or the undo of it) moved it
  const used = new Set(
    lotIds.length
      ? // filling an earlier short sale (CV-...) doesn't count: undoing the opening stock unwinds it
        (await db.select({ lotId: stockMoves.lotId }).from(stockMoves).where(and(eq(stockMoves.orgId, orgId), inArray(stockMoves.lotId, lotIds), sql`${stockMoves.docNo} not like 'OPN-%'`, sql`${stockMoves.docNo} not like 'CV-%'`))).map((r) => r.lotId)
      : [],
  );
  // lots that filled sales made before they were entered (and not unwound): undoing says so first
  const fills = lotIds.length
    ? (await db.select({ lotId: stockMoves.lotId, doc: stockMoves.docNo }).from(stockMoves).where(and(eq(stockMoves.orgId, orgId), inArray(stockMoves.lotId, lotIds), like(stockMoves.docNo, "CV-%"))))
    : [];
  const fillDocs = new Set(fills.map((f) => f.doc));
  const filled = new Set(fills.filter((f) => !f.doc.endsWith("-U") && !fillDocs.has(`${f.doc}-U`)).map((f) => f.lotId));
  const nameOf = await itemNames(db, orgId, [...new Set(rows.map((r) => r.itemId))]);
  const docs = new Map<string, { docNo: string; date: string; lots: Set<number>; items: Set<number>; value: number; undone: boolean }>();
  for (const r of rows) {
    const base = r.docNo.replace(/-R\d+$/, "");
    const d = docs.get(base) ?? { docNo: base, date: r.date, lots: new Set<number>(), items: new Set<number>(), value: 0, undone: false };
    if (base !== r.docNo) d.undone = true;
    else {
      d.lots.add(r.lotId);
      d.items.add(r.itemId);
      d.value = r2(d.value + Number(r.qty) * Number(r.cost ?? 0));
    }
    docs.set(base, d);
  }
  return [...docs.values()]
    .map((d) => ({ docNo: d.docNo, date: d.date, products: [...d.items].map((i) => nameOf.get(i) ?? "?").sort(), value: d.value, undone: d.undone, canUndo: !d.undone && ![...d.lots].some((l) => used.has(l)), filledShort: !d.undone && [...d.lots].some((l) => filled.has(l)) }))
    .sort((a, b) => (a.docNo < b.docNo ? 1 : -1));
}

/**
 * Take back an opening stock entered by mistake (10000 typed for 1000): its stock goes out again and
 * its entry in the books is reversed. Only while none of that stock has been sold or moved.
 */
export async function undoOpeningStock(tx: Tx, me: Actor, docNo: string): Promise<void> {
  if (!/^OPN-/.test(docNo)) throw new ApiError(404, "not_found", "Opening stock not found");
  const moves = await tx.select().from(stockMoves).where(and(eq(stockMoves.orgId, me.orgId), or(eq(stockMoves.docNo, docNo), like(stockMoves.docNo, `${docNo}-R%`))));
  if (!moves.some((m) => m.docNo === docNo)) throw new ApiError(404, "not_found", "Opening stock not found");
  if (moves.some((m) => m.docNo !== docNo)) throw new ApiError(409, "already_undone", "This opening stock was already undone");
  const items = [...new Set(moves.map((m) => m.itemId))];
  await lockItems(tx, items);
  const lotIds = moves.map((m) => m.lotId);
  const [other] = await tx
    .select({ id: stockMoves.id })
    .from(stockMoves)
    .where(and(eq(stockMoves.orgId, me.orgId), inArray(stockMoves.lotId, lotIds), sql`${stockMoves.docNo} <> ${docNo}`, sql`${stockMoves.docNo} not like 'CV-%'`))
    .limit(1);
  if (other) throw new ApiError(409, "used", "Some of this stock was already sold or moved, so it can't be undone. Correct the count on the Stock screen instead.");
  // it filled sales made before it was entered: those go back to being short
  const today = todayIST();
  const fills = (await tx.selectDistinct({ doc: stockMoves.docNo }).from(stockMoves).where(and(eq(stockMoves.orgId, me.orgId), inArray(stockMoves.lotId, lotIds), like(stockMoves.docNo, "CV-%")))).map((d) => d.doc);
  for (const d of fills.filter((x) => !x.endsWith("-U") && !fills.includes(`${x}-U`))) await reverseCover(tx, me, d, today, "Opening stock undone: sold before it was entered again");
  await insertMoves(tx, me, moves.map((m) => ({ lotId: m.lotId, itemId: m.itemId, type: "receipt" as const, qty: -Number(m.qty), date: m.moveDate, doc: `${docNo}-R1`, note: "Opening stock undone" })));
  await publish(tx, me, { type: "inventory.opening_stock_undone", ref: docNo });
  // other stock there may fill them instead
  await coverShort(tx, me, items, today);
}

/** Stock in from the Inventory screen (opening stock, quick receipt). */
export async function receive(tx: Tx, me: Actor, input: z.infer<typeof ReceiveInput>): Promise<{ docNo: string; lotNo: string }> {
  const doc = await nextDocNo(tx, me.orgId, "RCV", input.receivedOn);
  const { lotNo } = await stockIn(tx, me, { ...input, date: input.receivedOn, doc });
  return { docNo: doc, lotNo };
}

/** What a production run needs, and whether stock covers it (preview and commit). */
async function planProduction(db: Executor, me: Actor, itemId: number, qtyToMake: number, date: string) {
  const product = await getItem(db, me.orgId, itemId);
  if (product.itemType !== "finished_good") throw new ApiError(422, "not_product", "Only finished goods are produced");
  const recipe = (await activeRecipes(db, me.orgId, [itemId])).get(itemId);
  if (!recipe) return { product, plan: { itemId, qty: qtyToMake, bom: null, lines: [], ok: false } as ProductionPlanDTO, alloc: [] };
  const wanted = [...materialsFor(new Map([[itemId, recipe]]), new Map([[itemId, qtyToMake]]))].map(([id, n]) => ({ itemId: id, qty: q3(n.required) }));
  const alloc = await allocate(db, me.orgId, wanted, date);
  const lines = alloc.map((a) => ({ componentId: a.itemId, required: a.wanted, available: a.available, shortage: q3(a.wanted - a.available) }));
  const plan: ProductionPlanDTO = { itemId, qty: qtyToMake, bom: { id: recipe.bomId, version: recipe.version, outputQty: recipe.outputQty }, lines, ok: lines.every((l) => l.shortage === 0) };
  return { product, plan, alloc };
}

export async function previewProduction(me: Actor, input: z.infer<typeof ProduceInput>): Promise<ProductionPlanDTO> {
  return (await planProduction(await getDb(), me, input.itemId, input.qty, input.date)).plan;
}

/** Record a production run: +finished good (new batch), −materials per the active recipe (FEFO). */
export async function produce(tx: Tx, me: Actor, input: z.infer<typeof ProduceInput>): Promise<{ docNo: string; lotNo: string }> {
  assertNotFuture(input.date);
  const recipe = (await activeRecipes(tx, me.orgId, [input.itemId])).get(input.itemId);
  await lockItems(tx, [input.itemId, ...(recipe?.lines.map((l) => l.componentId) ?? [])]);
  const { product, plan, alloc } = await planProduction(tx, me, input.itemId, input.qty, input.date);
  if (!plan.bom) throw new ApiError(422, "no_bom", `${product.name} has no active bill of materials`);
  const short = alloc.filter((a) => a.available < a.wanted);
  if (short.length) throw await shortageError(tx, me.orgId, short, "", input.date);
  const lot = await newLot(tx, me, product, { receivedOn: input.date, storageId: input.storageId, lotNo: input.lotNo, expiryDate: input.expiryDate });
  const doc = await nextDocNo(tx, me.orgId, "PRD", input.date);
  const bomId = plan.bom.id;
  await insertMoves(tx, me, [
    { lotId: lot.id, itemId: product.id, type: "production", qty: input.qty, date: input.date, doc, note: input.note, bomId },
    ...alloc.flatMap((a) => a.allocations.map((x) => ({ lotId: x.lotId, itemId: a.itemId, type: "consumption" as const, qty: -x.qty, date: input.date, doc, bomId }))),
  ]);
  await publishMaterialsOut(tx, me, doc, input.date, "production");
  await coverShort(tx, me, [product.id], input.date);
  return { docNo: doc, lotNo: lot.lotNo };
}

/** Stock out of one item (distributed / issued), FEFO. */
export async function issue(tx: Tx, me: Actor, input: z.infer<typeof IssueInput>): Promise<{ docNo: string }> {
  const doc = await nextDocNo(tx, me.orgId, "ISS", input.date);
  await stockOut(tx, me, { lines: [{ itemId: input.itemId, qty: input.qty }], date: input.date, doc, note: input.note ?? "" });
  return { docNo: doc };
}

/** Correction after a physical count. Can't take a batch below zero. */
export async function adjust(tx: Tx, me: Actor, input: z.infer<typeof AdjustInput>): Promise<{ docNo: string }> {
  const [lot] = await tx.select().from(stockLots).where(and(eq(stockLots.id, input.lotId), eq(stockLots.orgId, me.orgId)));
  if (!lot) throw new ApiError(404, "not_found", "Lot not found");
  await lockItems(tx, [lot.itemId]);
  const bal = (await lotBalances(tx, me.orgId, [lot.itemId])).find((l) => l.id === lot.id)?.balance ?? 0;
  if (bal + input.qty < 0) throw new ApiError(422, "negative", `Lot ${lot.lotNo} has only ${q3(bal)}`);
  const today = todayIST();
  const doc = await nextDocNo(tx, me.orgId, "ADJ", today);
  await insertMoves(tx, me, [{ lotId: lot.id, itemId: lot.itemId, type: "adjustment", qty: input.qty, date: today, doc, note: input.reason }]);
  await publishMaterialsOut(tx, me, doc, today, "count");
  if (input.qty > 0) await coverShort(tx, me, [lot.itemId], today);
  return { docNo: doc };
}

/** Dispose of expired batches (whole remaining balance). The batches stay on record with zero stock. */
export async function writeOffExpired(tx: Tx, me: Actor, input: z.infer<typeof WriteOffInput>): Promise<{ docNo: string; count: number }> {
  const today = todayIST();
  const lots = await tx.select().from(stockLots).where(and(eq(stockLots.orgId, me.orgId), inArray(stockLots.id, input.lotIds)));
  const itemIds = [...new Set(lots.map((l) => l.itemId))];
  await lockItems(tx, itemIds);
  const balances = await lotBalances(tx, me.orgId, itemIds);
  const doc = await nextDocNo(tx, me.orgId, "EXP", today);
  const rows = lots
    .map((lot) => {
      if (!isExpired(lot.expiryDate, today)) throw new ApiError(422, "not_expired", `Lot ${lot.lotNo} hasn't expired`);
      return { lotId: lot.id, itemId: lot.itemId, type: "expiry_writeoff" as const, qty: -(balances.find((b) => b.id === lot.id)?.balance ?? 0), date: today, doc, note: input.note };
    })
    .filter((r) => r.qty < 0);
  await insertMoves(tx, me, rows);
  await publishMaterialsOut(tx, me, doc, today, "expiry");
  return { docNo: doc, count: rows.length };
}

// ---------------- queries ----------------

export async function stockOverview(me: Actor, type: ItemType): Promise<StockRowDTO[]> {
  const db = await getDb();
  const today = todayIST();
  const its = await itemFacts(db, me.orgId, { type });
  const lots = await lotBalances(db, me.orgId, its.map((i) => i.id));
  // what stock cost is the owner's business, like profit
  const seesCost = me.permissions.has("reports.view");
  return its.map((it) => {
    const mine = lots.filter((l) => l.itemId === it.id && l.balance > 0);
    const win = soonWindow(it.shelfLifeDays);
    let onHand = 0, soon = 0, expired = 0, value = 0;
    let next: string | null = null;
    // sold before it was entered: stock shows below zero (and its expected cost off the worth)
    for (const l of lots.filter((x) => x.itemId === it.id && x.balance < 0)) {
      onHand += l.balance;
      value += l.balance * Number(l.unitCost ?? 0);
    }
    for (const l of mine) {
      if (isExpired(l.expiryDate, today)) expired += l.balance;
      else {
        onHand += l.balance;
        value += l.balance * Number(l.unitCost ?? 0);
        const left = daysLeft(l.expiryDate, today);
        if (left !== null && left < win) soon += l.balance;
        if (l.expiryDate && (!next || l.expiryDate < next)) next = l.expiryDate;
      }
    }
    return { itemId: it.id, onHand: q3(onHand), expiringSoon: q3(soon), expired: q3(expired), lotCount: mine.length, nextExpiry: next, value: seesCost ? Math.round(value * 100) / 100 : null };
  });
}

/** Lots with stock. `expiredOnly` = the expired-stock screen (all item types). */
export async function listLots(me: Actor, o: { itemId?: number; expiredOnly?: boolean; type?: ItemType }): Promise<LotDTO[]> {
  const db = await getDb();
  const ids = o.itemId
    ? [o.itemId]
    : (await itemFacts(db, me.orgId, { type: o.type })).map((r) => r.id);
  const today = todayIST();
  return (await lotBalances(db, me.orgId, ids))
    .filter((l) => l.balance > 0 && (!o.expiredOnly || isExpired(l.expiryDate, today)))
    .sort((a, b) => (a.expiryDate ?? "9999").localeCompare(b.expiryDate ?? "9999") || a.id - b.id)
    .map((l) => ({ lotId: l.id, itemId: l.itemId, lotNo: l.lotNo, storageId: l.storageId, receivedOn: l.receivedOn, expiryDate: l.expiryDate, balance: q3(l.balance) }));
}

export async function listMoves(me: Actor, o: { itemId?: number; type?: ItemType; from?: string; to?: string; limit?: number }): Promise<MoveDTO[]> {
  const db = await getDb();
  const ofType = o.type && !o.itemId ? (await itemFacts(db, me.orgId, { type: o.type })).map((i) => i.id) : null;
  if (ofType?.length === 0) return [];
  const rows = await db
    .select({ m: stockMoves, lotNo: stockLots.lotNo })
    .from(stockMoves)
    .innerJoin(stockLots, eq(stockLots.id, stockMoves.lotId))
    .where(
      and(
        eq(stockMoves.orgId, me.orgId),
        o.itemId ? eq(stockMoves.itemId, o.itemId) : undefined,
        ofType ? inArray(stockMoves.itemId, ofType) : undefined,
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


/** Production runs (documents) per recipe version — implements bom's RecipeRuns port. */
export async function productionRunsByBom(db: Executor, bomIds: number[]): Promise<Map<number, number>> {
  if (!bomIds.length) return new Map();
  const rows = await db
    .select({ bomId: stockMoves.bomId, n: sql<number>`count(distinct ${stockMoves.docNo})` })
    .from(stockMoves)
    .where(inArray(stockMoves.bomId, bomIds))
    .groupBy(stockMoves.bomId);
  return new Map(rows.map((r) => [Number(r.bomId), Number(r.n)]));
}

/** Lot number and expiry by lot id (read model for documents that created the lots). */
export async function lotFacts(db: Executor, ids: number[]): Promise<Map<number, { lotNo: string; expiryDate: string | null }>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db.select({ id: stockLots.id, lotNo: stockLots.lotNo, expiryDate: stockLots.expiryDate }).from(stockLots).where(inArray(stockLots.id, unique));
  return new Map(rows.map((r) => [r.id, { lotNo: r.lotNo, expiryDate: r.expiryDate }]));
}
