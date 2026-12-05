import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, assertNotFuture, day, type Executor, getDb, nextDocNo, optionalText, pan, phone, rate as money, stockQty as qty, type Tx } from "@/modules/platform";
import { activeRecipes, materialsFor } from "@/modules/bom";
import { items, units } from "@/modules/catalog/schema";
import { publish } from "@/modules/events";
import type { Actor } from "@/modules/identity";
import { stockIn, usableStock } from "@/modules/inventory";
import { suppliers } from "@/modules/parties/schema";
import { projectedQty } from "@/modules/planning";
import { q3, r2, todayIST } from "@/modules/platform/client";
import { stockLots } from "@/modules/inventory/schema";
import { goodsReceipts, grnLines, poLines, purchaseOrders } from "./schema";
import type { GrnDTO, PlanRowDTO, PoDTO, PoStatus, PurchasePlanDTO } from "./types";

/**
 * Procurement, designed around three questions a store-keeper actually asks:
 *   1. "What do I need to buy?"     → purchasePlan(): projection × recipe − stock − already ordered
 *   2. "Order it"                   → one purchase order per supplier, sent on WhatsApp
 *   3. "The lorry came"             → receiveGoods(): pre-filled from the order; creates stock lots
 *                                     and a numbered goods receipt (GRN) in one transaction
 */

const OPEN: PoStatus[] = ["draft", "ordered", "partly_received"];

// ---------------- plan ----------------

/** "2027-01": the month's projected sales → materials needed, against stock and open orders. */
export async function purchasePlan(me: Actor, period: string): Promise<PurchasePlanDTO> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ApiError(400, "bad_period", "Pick a month");
  const db = await getDb();
  const productQty = await projectedQty(db, me.orgId, period);
  const recipes = await activeRecipes(db, me.orgId, [...productQty.keys()]);
  const need = materialsFor(recipes, productQty);

  // open orders (drafts count too — so nobody orders the same thing twice)
  const onOrderRows = await db
    .select({ itemId: poLines.itemId, open: sql<string>`sum(greatest(${poLines.qty} - ${poLines.receivedQty}, 0))` })
    .from(poLines)
    .innerJoin(purchaseOrders, eq(purchaseOrders.id, poLines.poId))
    .where(and(eq(purchaseOrders.orgId, me.orgId), inArray(purchaseOrders.status, OPEN)))
    .groupBy(poLines.itemId);
  const onOrder = new Map(onOrderRows.map((r) => [r.itemId, Number(r.open)]));

  const materialIds = [...new Set([...need.keys(), ...onOrder.keys()])];
  const mats = materialIds.length
    ? await db
        .select({ id: items.id, supplierId: items.preferredSupplierId, allowDecimal: units.allowDecimal, sortOrder: items.sortOrder, type: items.itemType })
        .from(items)
        .innerJoin(units, eq(units.id, items.unitId))
        .where(inArray(items.id, materialIds))
    : [];
  const stock = await usableStock(db, me.orgId, materialIds);
  const rows: PlanRowDTO[] = mats
    .filter((m) => need.has(m.id))
    .map((m) => {
      const n = need.get(m.id)!;
      const inStock = stock.get(m.id) ?? 0;
      const required = q3(n.required);
      const open = q3(onOrder.get(m.id) ?? 0);
      let toBuy = Math.max(0, required - inStock - open);
      toBuy = m.allowDecimal ? Math.ceil(toBuy * 100) / 100 : Math.ceil(toBuy - 1e-9);
      return { itemId: m.id, required, inStock, onOrder: open, toBuy, supplierId: m.supplierId, usedFor: [...n.usedFor].map(([itemId, q]) => ({ itemId, qty: q3(q) })) };
    })
    .sort((a, b) => b.toBuy - a.toBuy || (mats.find((m) => m.id === a.itemId)!.sortOrder - mats.find((m) => m.id === b.itemId)!.sortOrder));

  const [y, mo] = period.split("-").map(Number);
  return {
    period,
    periodLabel: new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
    products: [...productQty].map(([itemId, q]) => ({ itemId, qty: q, source: "projection" as const })),
    missingBom: [...productQty.keys()].filter((id) => !recipes.has(id)),
    rows,
  };
}

// ---------------- purchase orders ----------------

const PoLineInput = z.object({ itemId: z.number().int().positive(), qty, rate: money });

export const PoInput = z.object({
  supplierId: z.number().int().positive(),
  expectedDate: day.nullish(),
  notes: z.string().trim().max(500).nullish(),
  lines: z.array(PoLineInput).min(1, "Add at least one item").max(200),
});

export const PlanOrdersInput = z.object({
  expectedDate: day.nullish(),
  lines: z.array(z.object({ itemId: z.number().int().positive(), qty, supplierId: z.number().int().positive() })).min(1, "Tick at least one item").max(500),
});

async function assertSupplier(db: Executor, orgId: number, id: number) {
  const [s] = await db.select().from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.orgId, orgId)));
  if (!s) throw new ApiError(422, "bad_supplier", "Pick a supplier");
  return s;
}

async function assertMaterials(db: Executor, orgId: number, lines: { itemId: number }[]) {
  const ids = lines.map((l) => l.itemId);
  if (new Set(ids).size !== ids.length) throw new ApiError(422, "duplicate", "An item appears twice in the order");
  const found = await db.select({ id: items.id, type: items.itemType, price: items.purchasePrice }).from(items).where(and(eq(items.orgId, orgId), inArray(items.id, ids)));
  if (found.length !== ids.length) throw new ApiError(422, "bad_item", "Unknown item");
  return new Map(found.map((f) => [f.id, f]));
}

async function insertPo(tx: Tx, me: Actor, input: z.infer<typeof PoInput>) {
  await assertSupplier(tx, me.orgId, input.supplierId);
  const known = await assertMaterials(tx, me.orgId, input.lines);
  const today = todayIST();
  const poNo = await nextDocNo(tx, me.orgId, "PO", today);
  const [po] = await tx
    .insert(purchaseOrders)
    .values({ orgId: me.orgId, poNo, supplierId: input.supplierId, orderDate: today, expectedDate: input.expectedDate ?? null, notes: input.notes ?? null, createdBy: me.username })
    .returning();
  await tx.insert(poLines).values(
    input.lines.map((l, i) => {
      const rate = l.rate ?? (known.get(l.itemId)?.price != null ? Number(known.get(l.itemId)!.price) : null);
      return { poId: po.id, itemId: l.itemId, qty: String(q3(l.qty)), rate: rate === null ? null : String(rate), position: i };
    }),
  );
  return po.id;
}

export async function createPo(tx: Tx, me: Actor, input: z.infer<typeof PoInput>): Promise<{ id: number }> {
  return { id: await insertPo(tx, me, input) };
}

/** From the plan: one draft order per supplier. */
export async function createOrdersFromPlan(tx: Tx, me: Actor, input: z.infer<typeof PlanOrdersInput>): Promise<{ ids: number[] }> {
  const bySupplier = new Map<number, { itemId: number; qty: number; rate: null }[]>();
  for (const l of input.lines) bySupplier.set(l.supplierId, [...(bySupplier.get(l.supplierId) ?? []), { itemId: l.itemId, qty: l.qty, rate: null }]);
  const ids: number[] = [];
  for (const [supplierId, lines] of bySupplier) ids.push(await insertPo(tx, me, { supplierId, lines, expectedDate: input.expectedDate ?? null, notes: null }));
  return { ids };
}

async function loadPo(db: Executor, orgId: number, id: number) {
  const [po] = await db.select().from(purchaseOrders).where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.orgId, orgId)));
  if (!po) throw new ApiError(404, "not_found", "Purchase order not found");
  return po;
}

async function toPoDTOs(db: Executor, rows: (typeof purchaseOrders.$inferSelect)[]): Promise<PoDTO[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const lines = await db.select().from(poLines).where(inArray(poLines.poId, ids)).orderBy(asc(poLines.position));
  const grns = await db.select({ id: goodsReceipts.id, poId: goodsReceipts.poId, grnNo: goodsReceipts.grnNo, receivedOn: goodsReceipts.receivedOn }).from(goodsReceipts).where(inArray(goodsReceipts.poId, ids)).orderBy(asc(goodsReceipts.id));
  return rows.map((po) => ({
    id: po.id,
    poNo: po.poNo,
    supplierId: po.supplierId,
    status: po.status,
    orderDate: po.orderDate,
    expectedDate: po.expectedDate,
    notes: po.notes,
    createdBy: po.createdBy,
    orderedAt: po.orderedAt?.toISOString() ?? null,
    lines: lines.filter((l) => l.poId === po.id).map((l) => ({ id: l.id, itemId: l.itemId, qty: Number(l.qty), rate: l.rate === null ? null : Number(l.rate), receivedQty: Number(l.receivedQty) })),
    receipts: grns.filter((g) => g.poId === po.id).map(({ id, grnNo, receivedOn }) => ({ id, grnNo, receivedOn })),
  }));
}

export async function listPos(me: Actor, o: { open?: boolean; limit?: number }): Promise<PoDTO[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.orgId, me.orgId), o.open ? inArray(purchaseOrders.status, OPEN) : undefined))
    .orderBy(desc(purchaseOrders.id))
    .limit(o.limit ?? 200);
  return toPoDTOs(db, rows);
}

export async function getPo(me: Actor, id: number): Promise<PoDTO> {
  const db = await getDb();
  return (await toPoDTOs(db, [await loadPo(db, me.orgId, id)]))[0];
}

/** Drafts only: everything can change. Once ordered, only notes/expected date. */
export async function updatePo(me: Actor, id: number, input: z.infer<typeof PoInput>): Promise<PoDTO> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const po = await loadPo(tx, me.orgId, id);
    if (po.status !== "draft") {
      if (po.status === "cancelled" || po.status === "received") throw new ApiError(409, "closed", "This order is closed");
      await tx.update(purchaseOrders).set({ expectedDate: input.expectedDate ?? null, notes: input.notes ?? null, updatedAt: sql`now()` }).where(eq(purchaseOrders.id, id));
      return;
    }
    await assertSupplier(tx, me.orgId, input.supplierId);
    await assertMaterials(tx, me.orgId, input.lines);
    await tx.update(purchaseOrders).set({ supplierId: input.supplierId, expectedDate: input.expectedDate ?? null, notes: input.notes ?? null, updatedAt: sql`now()` }).where(eq(purchaseOrders.id, id));
    await tx.delete(poLines).where(eq(poLines.poId, id));
    await tx.insert(poLines).values(input.lines.map((l, i) => ({ poId: id, itemId: l.itemId, qty: String(q3(l.qty)), rate: l.rate === null ? null : String(l.rate), position: i })));
  });
  return getPo(me, id);
}

export const PoActionInput = z.object({ action: z.enum(["ordered", "cancel", "close", "delete"]) });

/**
 * ordered: the order was sent to the supplier (draft → ordered).
 * cancel:  nothing received yet → cancelled.  close: partly received, no more coming → received.
 * delete:  drafts only (a typo'd order that was never sent).
 */
export async function poAction(me: Actor, id: number, action: z.infer<typeof PoActionInput>["action"]): Promise<PoDTO | null> {
  const db = await getDb();
  const po = await loadPo(db, me.orgId, id);
  const set = (status: PoStatus, extra: Partial<typeof purchaseOrders.$inferInsert> = {}) =>
    db.update(purchaseOrders).set({ status, updatedAt: sql`now()`, ...extra }).where(eq(purchaseOrders.id, id));
  switch (action) {
    case "ordered":
      if (po.status === "draft") await set("ordered", { orderedBy: me.username, orderedAt: new Date() });
      break;
    case "cancel":
      if (po.status === "partly_received") throw new ApiError(409, "has_receipts", "Some goods were already received — use “Close order” instead");
      if (po.status === "received") throw new ApiError(409, "closed", "This order is already complete");
      await set("cancelled");
      break;
    case "close":
      if (po.status !== "partly_received") throw new ApiError(409, "bad_state", "Only a partly received order can be closed");
      await set("received");
      break;
    case "delete":
      if (po.status !== "draft") throw new ApiError(409, "not_draft", "Only a draft can be deleted — cancel it instead");
      await db.delete(purchaseOrders).where(eq(purchaseOrders.id, id));
      return null;
  }
  return getPo(me, id);
}

// ---------------- goods receipts ----------------

export const ReceiveGoodsInput = z.object({
  poId: z.number().int().positive(),
  receivedOn: day,
  invoiceNo: z.string().trim().max(60).nullish(),
  notes: z.string().trim().max(500).nullish(),
  lines: z
    .array(
      z.object({
        poLineId: z.number().int().positive(),
        /** 0 = nothing of this item came this time */
        qty: z.number().min(0).max(10_000_000),
        rate: money,
        expiryDate: day.nullish(),
        lotNo: z.string().trim().max(40).nullish(),
      }),
    )
    .min(1),
});

/** Goods arrived: lots + receipt moves + GRN, and the order's received quantities, all-or-nothing. */
export async function receiveGoods(tx: Tx, me: Actor, input: z.infer<typeof ReceiveGoodsInput>): Promise<{ id: number; grnNo: string }> {
  assertNotFuture(input.receivedOn);
  const po = await loadPo(tx, me.orgId, input.poId);
  if (po.status === "cancelled" || po.status === "received") throw new ApiError(409, "closed", `Order ${po.poNo} is already closed`);
  const lines = await tx.select().from(poLines).where(eq(poLines.poId, po.id));
  const taking = input.lines.filter((l) => l.qty > 0);
  if (!taking.length) throw new ApiError(422, "empty", "Enter the quantity received for at least one item");
  for (const l of taking) if (!lines.find((x) => x.id === l.poLineId)) throw new ApiError(422, "bad_line", "That item isn't on this order");
  const supplier = await assertSupplier(tx, me.orgId, po.supplierId);
  const grnNo = await nextDocNo(tx, me.orgId, "MR", input.receivedOn);
  const [grn] = await tx
    .insert(goodsReceipts)
    .values({ orgId: me.orgId, grnNo, poId: po.id, source: "vendor", supplierId: po.supplierId, receivedOn: input.receivedOn, invoiceNo: input.invoiceNo || null, notes: input.notes ?? null, createdBy: me.username })
    .returning();
  await recordReceipt(tx, me, {
    grnId: grn.id,
    grnNo,
    date: input.receivedOn,
    from: { kind: "vendor", supplierId: supplier.id, name: supplier.name },
    note: `${supplier.name} · ${po.poNo}${input.invoiceNo ? ` · bill ${input.invoiceNo}` : ""}`,
    lines: taking.map((l) => {
      const pl = lines.find((x) => x.id === l.poLineId)!;
      return { itemId: pl.itemId, poLineId: pl.id, qty: l.qty, rate: l.rate ?? (pl.rate === null ? null : Number(pl.rate)), lotNo: l.lotNo, expiryDate: l.expiryDate };
    }),
  });
  for (const l of taking) await tx.update(poLines).set({ receivedQty: sql`${poLines.receivedQty} + ${String(q3(l.qty))}` }).where(eq(poLines.id, l.poLineId));
  const after = await tx.select().from(poLines).where(eq(poLines.poId, po.id));
  const complete = after.every((l) => Number(l.receivedQty) >= Number(l.qty) - 1e-9);
  await tx
    .update(purchaseOrders)
    .set({ status: complete ? "received" : "partly_received", orderedAt: po.orderedAt ?? new Date(), orderedBy: po.orderedBy ?? me.username, updatedAt: sql`now()` })
    .where(eq(purchaseOrders.id, po.id));
  return { id: grn.id, grnNo };
}

export const DirectReceiptInput = z
  .object({
    /** vendor = bought (no order); donor = given free (temples) */
    source: z.enum(["vendor", "donor"]),
    supplierId: z.number().int().positive().nullish(),
    donor: z
      .object({
        name: z.string().trim().min(1, "Donor name is required").max(120),
        phone,
        address: optionalText(400),
        pan,
      })
      .nullish(),
    receivedOn: day,
    invoiceNo: z.string().trim().max(60).nullish(),
    notes: z.string().trim().max(500).nullish(),
    lines: z
      .array(z.object({ itemId: z.number().int().positive(), qty, rate: money, expiryDate: day.nullish(), lotNo: z.string().trim().max(40).nullish() }))
      .min(1, "Add at least one item")
      .max(200),
  })
  .superRefine((v, ctx) => {
    if (v.source === "vendor" && !v.supplierId) ctx.addIssue({ code: "custom", message: "Pick the vendor", path: ["supplierId"] });
    if (v.source === "donor" && !v.donor) ctx.addIssue({ code: "custom", message: "Enter the donor's name", path: ["donor"] });
  });

/**
 * Material arrived without a purchase order — bought from a vendor, or donated. Same stock effect.
 * For donations, `rate` is an optional estimated value per unit (for the acknowledgement), not a price owed.
 */
export async function receiveDirect(tx: Tx, me: Actor, input: z.infer<typeof DirectReceiptInput>): Promise<{ id: number; grnNo: string }> {
  assertNotFuture(input.receivedOn);
  const supplier = input.source === "vendor" ? await assertSupplier(tx, me.orgId, input.supplierId!) : null;
  const donor = input.source === "donor" ? input.donor! : null;
  const known = await assertMaterials(tx, me.orgId, input.lines);
  const grnNo = await nextDocNo(tx, me.orgId, "MR", input.receivedOn);
  const [grn] = await tx
    .insert(goodsReceipts)
    .values({
      orgId: me.orgId,
      grnNo,
      poId: null,
      source: input.source,
      supplierId: supplier?.id ?? null,
      donorName: donor?.name ?? null,
      donorPhone: donor?.phone ?? null,
      donorAddress: donor?.address ?? null,
      donorPan: donor?.pan ?? null,
      receivedOn: input.receivedOn,
      invoiceNo: input.invoiceNo || null,
      notes: input.notes ?? null,
      createdBy: me.username,
    })
    .returning();
  await recordReceipt(tx, me, {
    grnId: grn.id,
    grnNo,
    date: input.receivedOn,
    from: supplier ? { kind: "vendor", supplierId: supplier.id, name: supplier.name } : { kind: "donor", name: donor!.name },
    note: `${supplier ? supplier.name : `Donation from ${donor!.name}`}${input.invoiceNo ? ` · bill ${input.invoiceNo}` : ""}`,
    lines: input.lines.map((l) => {
      const price = known.get(l.itemId)?.price;
      // donors: only what the user typed (an estimate); vendors: typed price, else the usual price
      return { itemId: l.itemId, poLineId: null, qty: l.qty, rate: l.rate ?? (supplier && price != null ? Number(price) : null), lotNo: l.lotNo, expiryDate: l.expiryDate };
    }),
  });
  return { id: grn.id, grnNo };
}

/** Receipt lines → stock batches (valued at the rate) + MR lines; then the receipt is published for the books. */
async function recordReceipt(
  tx: Tx,
  me: Actor,
  r: {
    grnId: number;
    grnNo: string;
    date: string;
    from: { kind: "vendor"; supplierId: number; name: string } | { kind: "donor"; name: string };
    note: string;
    lines: { itemId: number; poLineId: number | null; qty: number; rate: number | null; lotNo?: string | null; expiryDate?: string | null }[];
  },
) {
  const types = new Map((await tx.select({ id: items.id, type: items.itemType }).from(items).where(and(eq(items.orgId, me.orgId), inArray(items.id, r.lines.map((l) => l.itemId))))).map((t) => [t.id, t.type]));
  const value = { raw: 0, packing: 0 };
  for (const l of r.lines) {
    const lot = await stockIn(tx, me, { itemId: l.itemId, qty: l.qty, date: r.date, doc: r.grnNo, note: r.note, lotNo: l.lotNo, expiryDate: l.expiryDate ?? null, unitCost: l.rate });
    await tx.insert(grnLines).values({ grnId: r.grnId, poLineId: l.poLineId, itemId: l.itemId, qty: String(q3(l.qty)), rate: l.rate === null ? null : String(l.rate), lotId: lot.lotId });
    if (l.rate !== null) value[types.get(l.itemId) === "packing_material" ? "packing" : "raw"] += l.qty * l.rate;
  }
  await publish(tx, me, { type: "procurement.goods_received", date: r.date, ref: r.grnNo, from: r.from, value: { raw: r2(value.raw), packing: r2(value.packing) } });
}

/** Past donors (latest details per mobile / name), for type-ahead on the receipt form. */
export async function listDonors(me: Actor): Promise<{ name: string; phone: string | null; address: string | null; pan: string | null; count: number }[]> {
  const db = await getDb();
  const rows = await db
    .select({ name: goodsReceipts.donorName, phone: goodsReceipts.donorPhone, address: goodsReceipts.donorAddress, pan: goodsReceipts.donorPan, id: goodsReceipts.id })
    .from(goodsReceipts)
    .where(and(eq(goodsReceipts.orgId, me.orgId), eq(goodsReceipts.source, "donor")))
    .orderBy(desc(goodsReceipts.id))
    .limit(2000);
  const seen = new Map<string, { name: string; phone: string | null; address: string | null; pan: string | null; count: number }>();
  for (const r of rows) {
    const key = r.phone?.replace(/\D/g, "") || r.name!.toLowerCase();
    const prev = seen.get(key);
    if (prev) prev.count++;
    else seen.set(key, { name: r.name!, phone: r.phone, address: r.address, pan: r.pan, count: 1 });
  }
  return [...seen.values()];
}

export async function listGrns(me: Actor, o: { from?: string; to?: string; limit?: number }): Promise<GrnDTO[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(goodsReceipts)
    .where(and(eq(goodsReceipts.orgId, me.orgId), o.from ? gte(goodsReceipts.receivedOn, o.from) : undefined, o.to ? lte(goodsReceipts.receivedOn, o.to) : undefined))
    .orderBy(desc(goodsReceipts.id))
    .limit(o.limit ?? 200);
  return toGrnDTOs(db, rows);
}

export async function getGrn(me: Actor, id: number): Promise<GrnDTO> {
  const db = await getDb();
  const [g] = await db.select().from(goodsReceipts).where(and(eq(goodsReceipts.id, id), eq(goodsReceipts.orgId, me.orgId)));
  if (!g) throw new ApiError(404, "not_found", "Receipt not found");
  return (await toGrnDTOs(db, [g]))[0];
}

async function toGrnDTOs(db: Executor, rows: (typeof goodsReceipts.$inferSelect)[]): Promise<GrnDTO[]> {
  if (!rows.length) return [];
  const lines = await db
    .select({ grnId: grnLines.grnId, itemId: grnLines.itemId, qty: grnLines.qty, rate: grnLines.rate, lotNo: stockLots.lotNo, expiryDate: stockLots.expiryDate })
    .from(grnLines)
    .innerJoin(stockLots, eq(stockLots.id, grnLines.lotId))
    .where(inArray(grnLines.grnId, rows.map((r) => r.id)))
    .orderBy(asc(grnLines.id));
  const poIds = rows.map((r) => r.poId).filter((x): x is number => x !== null);
  const pos = poIds.length ? await db.select({ id: purchaseOrders.id, poNo: purchaseOrders.poNo }).from(purchaseOrders).where(inArray(purchaseOrders.id, poIds)) : [];
  return rows.map((g) => ({
    id: g.id,
    grnNo: g.grnNo,
    poId: g.poId,
    poNo: pos.find((p) => p.id === g.poId)?.poNo ?? null,
    source: g.source,
    supplierId: g.supplierId,
    donor: g.source === "donor" ? { name: g.donorName!, phone: g.donorPhone, address: g.donorAddress, pan: g.donorPan } : null,
    receivedOn: g.receivedOn,
    invoiceNo: g.invoiceNo,
    notes: g.notes,
    createdBy: g.createdBy,
    createdAt: g.createdAt.toISOString(),
    lines: lines.filter((l) => l.grnId === g.id).map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: l.rate === null ? null : Number(l.rate), lotNo: l.lotNo, expiryDate: l.expiryDate })),
  }));
}
