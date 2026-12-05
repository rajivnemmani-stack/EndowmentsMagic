import "server-only";
import { pricesOn } from "@/modules/pricing";
import { and, asc, between, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, assertNotFuture, type Executor, getDb, type Tx } from "@/modules/platform";
import { items } from "@/modules/catalog/schema";
import { salesDays, salesLines } from "./schema";
import type { Actor } from "@/modules/identity";
import { isDay, q3, r2 } from "@/modules/platform/client";
import { availability, putBack, stockOut } from "@/modules/inventory";
import { publish } from "@/modules/events";
import type { SalesDayDTO, SalesDaySummaryDTO, SalesShortageDTO } from "./types";

/**
 * Daily sales: one tally sheet per day.
 *  - open:   a draft; saved as a full replace (safe to repeat after a power cut).
 *  - close:  takes the sold quantities out of stock, oldest expiry first (FEFO), as "issue" moves
 *            whose doc_no is the day's doc number (SAL-20261203).
 *  - reopen: puts back exactly what the day took out (reversal moves, doc_no SAL-…-R1), so the
 *            ledger stays append-only and reports net out correctly.
 */

export const SalesSaveInput = z.object({
  notes: z.string().trim().max(500).nullish(),
  lines: z
    .array(
      z.object({
        itemId: z.number().int().positive(),
        qty: z.number().positive().max(10_000_000),
        rate: z.number().min(0).max(10_000_000).nullable().default(null),
      }),
    )
    .max(1000),
});

export const dayParam = (d: string) => {
  if (!isDay(d)) throw new ApiError(400, "bad_date", "Use a date like 2026-12-03");
  return d;
};
const docFor = (date: string) => `SAL-${date.replaceAll("-", "")}`;

async function findDay(db: Executor, orgId: number, date: string) {
  const [d] = await db.select().from(salesDays).where(and(eq(salesDays.orgId, orgId), eq(salesDays.saleDate, date)));
  return d ?? null;
}

export async function getDay(me: Actor, date: string): Promise<SalesDayDTO> {
  const db = await getDb();
  const d = await findDay(db, me.orgId, date);
  if (!d) return { id: null, saleDate: date, status: "open", docNo: null, notes: null, lines: [], hasImage: false, updatedBy: null, updatedAt: null, closedBy: null, closedAt: null };
  const lines = await db.select().from(salesLines).where(eq(salesLines.salesDayId, d.id)).orderBy(asc(salesLines.id));
  return {
    id: d.id,
    saleDate: d.saleDate,
    status: d.status,
    docNo: d.docNo,
    notes: d.notes,
    lines: lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: l.rate === null ? null : Number(l.rate) })),
    hasImage: !!d.sourceImagePath,
    updatedBy: d.updatedBy,
    updatedAt: d.updatedAt.toISOString(),
    closedBy: d.closedBy,
    closedAt: d.closedAt?.toISOString() ?? null,
  };
}

/** Days with sales between two dates (for the calendar strip and the month list). */
export async function listDays(me: Actor, from: string, to: string): Promise<SalesDaySummaryDTO[]> {
  const db = await getDb();
  const rows = await db
    .select({
      saleDate: salesDays.saleDate,
      status: salesDays.status,
      qty: sql<string>`coalesce(sum(${salesLines.qty}), 0)`,
      amount: sql<string>`coalesce(sum(${salesLines.qty} * coalesce(${salesLines.rate}, 0)), 0)`,
      lineCount: sql<number>`count(${salesLines.id})`,
    })
    .from(salesDays)
    .leftJoin(salesLines, eq(salesLines.salesDayId, salesDays.id))
    .where(and(eq(salesDays.orgId, me.orgId), between(salesDays.saleDate, from, to)))
    .groupBy(salesDays.id)
    .orderBy(asc(salesDays.saleDate));
  return rows.map((r) => ({ saleDate: r.saleDate, status: r.status, qty: Number(r.qty), amount: Math.round(Number(r.amount) * 100) / 100, lineCount: Number(r.lineCount) }));
}

/** Full replace of an open day's lines. */
export async function saveDay(me: Actor, date: string, input: z.infer<typeof SalesSaveInput>): Promise<SalesDayDTO> {
  assertNotFuture(date);
  const ids = input.lines.map((l) => l.itemId);
  if (new Set(ids).size !== ids.length) throw new ApiError(422, "duplicate", "A product appears twice");
  const db = await getDb();
  if (ids.length) {
    const found = await db
      .select({ id: items.id, type: items.itemType, unit: sql<boolean>`(select allow_decimal from units where units.id = ${items.unitId})`, name: items.name })
      .from(items)
      .where(and(eq(items.orgId, me.orgId), inArray(items.id, ids)));
    if (found.length !== ids.length || found.some((f) => f.type !== "finished_good")) throw new ApiError(422, "bad_item", "Only finished goods can be sold");
    for (const l of input.lines) {
      const f = found.find((x) => x.id === l.itemId)!;
      if (!f.unit && !Number.isInteger(l.qty)) throw new ApiError(422, "whole_only", `${f.name}: whole numbers only`);
    }
  }
  // no rate typed → the price in force on the sale date (price master)
  const prices = input.lines.some((l) => l.rate === null || l.rate === undefined) ? await pricesOn(me.orgId, date) : {};
  await db.transaction(async (tx) => {
    let d = await findDay(tx, me.orgId, date);
    if (d?.status === "closed") throw new ApiError(409, "closed", "This day is closed. Reopen it to make changes.");
    if (!d) {
      [d] = await tx
        .insert(salesDays)
        .values({ orgId: me.orgId, saleDate: date, docNo: docFor(date), notes: input.notes ?? null, createdBy: me.username, updatedBy: me.username })
        .onConflictDoUpdate({ target: [salesDays.orgId, salesDays.saleDate], set: { updatedAt: sql`now()` } })
        .returning();
      if (d.status === "closed") throw new ApiError(409, "closed", "This day is closed. Reopen it to make changes.");
    }
    await tx.update(salesDays).set({ notes: input.notes ?? null, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(salesDays.id, d.id));
    await tx.delete(salesLines).where(eq(salesLines.salesDayId, d.id));
    if (input.lines.length)
      await tx.insert(salesLines).values(input.lines.map((l) => ({ salesDayId: d.id, itemId: l.itemId, qty: String(q3(l.qty)), rate: l.rate != null ? String(l.rate) : prices[l.itemId] != null ? String(prices[l.itemId]) : null })));
  });
  return getDay(me, date);
}

export async function checkClose(me: Actor, date: string): Promise<SalesShortageDTO[]> {
  const day = await getDay(me, date);
  return (await availability(await getDb(), me.orgId, day.lines, date))
    .filter((s) => s.available < s.wanted)
    .map((s) => ({ itemId: s.itemId, sold: s.wanted, available: s.available }));
}

/** Close a day: stock goes out (FEFO) and the takings are published for the books. */
export async function closeDay(tx: Tx, me: Actor, date: string): Promise<{ docNo: string; status: "closed" }> {
  assertNotFuture(date);
  const d = await findDay(tx, me.orgId, date);
  if (!d) throw new ApiError(422, "empty", "Nothing entered for this day yet");
  if (d.status === "closed") return { docNo: d.docNo, status: "closed" }; // already done (e.g. a retry)
  const lines = await tx.select().from(salesLines).where(eq(salesLines.salesDayId, d.id));
  if (!lines.length) throw new ApiError(422, "empty", "Nothing entered for this day yet");
  await stockOut(tx, me, {
    lines: lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })),
    date,
    doc: d.docNo,
    note: "Daily sales",
    shortageHint: "Record the production first, then close the day.",
  });
  await tx.update(salesDays).set({ status: "closed", closedBy: me.username, closedAt: sql`now()`, updatedAt: sql`now()` }).where(eq(salesDays.id, d.id));
  const amount = r2(lines.reduce((s, l) => s + Number(l.qty) * Number(l.rate ?? 0), 0));
  await publish(tx, me, { type: "sales.day_closed", date, ref: d.docNo, amount });
  return { docNo: d.docNo, status: "closed" };
}

/** Reopen a closed day: its stock is put back and its takings withdrawn from the books. */
export async function reopenDay(tx: Tx, me: Actor, date: string): Promise<{ status: "open" }> {
  const d = await findDay(tx, me.orgId, date);
  if (!d) throw new ApiError(404, "not_found", "No sales for this day");
  if (d.status === "open") return { status: "open" };
  const attempt = d.reopenCount + 1;
  await putBack(tx, me, { doc: d.docNo, attempt, date, note: "Daily sales reopened — stock put back" });
  await tx.update(salesDays).set({ status: "open", reopenCount: attempt, closedBy: null, closedAt: null, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(salesDays.id, d.id));
  await publish(tx, me, { type: "sales.day_reopened", ref: d.docNo });
  return { status: "open" };
}

/** The photographed paper sheet a day was read from (kept for audit). Creates the day if needed. */
export async function setDayImage(me: Actor, date: string, file: string | null): Promise<void> {
  assertNotFuture(date);
  const db = await getDb();
  let d = await findDay(db, me.orgId, date);
  if (d?.status === "closed") throw new ApiError(409, "closed", "This day is closed. Reopen it to make changes.");
  if (!d) {
    if (!file) return;
    [d] = await db
      .insert(salesDays)
      .values({ orgId: me.orgId, saleDate: date, docNo: docFor(date), createdBy: me.username, updatedBy: me.username })
      .onConflictDoUpdate({ target: [salesDays.orgId, salesDays.saleDate], set: { updatedAt: sql`now()` } })
      .returning();
  }
  await db.update(salesDays).set({ sourceImagePath: file, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(salesDays.id, d.id));
}

export async function dayImage(me: Actor, date: string): Promise<string | null> {
  const db = await getDb();
  return (await findDay(db, me.orgId, date))?.sourceImagePath ?? null;
}

/** Any sold quantity of these items with decimals? (see catalog FractionalQuantityCheck) */
export async function hasFractionalSale(db: Executor, orgId: number, itemIds: number[]): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(salesLines)
    .innerJoin(salesDays, eq(salesDays.id, salesLines.salesDayId))
    .where(and(eq(salesDays.orgId, orgId), inArray(salesLines.itemId, itemIds), sql`${salesLines.qty} <> trunc(${salesLines.qty})`));
  return Number(r.n) > 0;
}
