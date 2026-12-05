import "server-only";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, getDb } from "@/modules/platform";
import { itemPrices } from "./schema";
import { items } from "@/modules/catalog/schema";
import type { Actor } from "@/modules/identity";
import { isDay, todayIST } from "@/modules/platform/client";

/**
 * Price master (selling prices of finished goods) with dated revisions.
 *   price on a day = the revision with the latest effective_from ≤ that day.
 * Revisions in force today or earlier are history: never edited or removed (sales already used
 * them). Future revisions can be changed or withdrawn until their date.
 */

interface PriceRevisionDTO {
  id: number;
  itemId: number;
  price: number;
  effectiveFrom: string;
  note: string | null;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  /** past = was in force before; current = in force today; upcoming = scheduled */
  state: "past" | "current" | "upcoming";
}

export const ReviseInput = z.object({
  effectiveFrom: z.string().refine(isDay, "Pick a date"),
  note: z.string().trim().max(200).nullish().transform((v) => v || null),
  /** one or many products at once (e.g. "all laddus +10% from 1 Jan") */
  prices: z.array(z.object({ itemId: z.number().int().positive(), price: z.number().min(0).max(10_000_000) })).min(1).max(1000),
});

export async function priceHistory(me: Actor): Promise<PriceRevisionDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(itemPrices).where(eq(itemPrices.orgId, me.orgId)).orderBy(asc(itemPrices.itemId), desc(itemPrices.effectiveFrom));
  const today = todayIST();
  const currentFor = new Map<number, number>();
  for (const r of rows) if (r.effectiveFrom <= today && !currentFor.has(r.itemId)) currentFor.set(r.itemId, r.id);
  return rows.map((r) => ({
    id: r.id,
    itemId: r.itemId,
    price: Number(r.price),
    effectiveFrom: r.effectiveFrom,
    note: r.note,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
    updatedBy: r.updatedBy,
    updatedAt: r.updatedAt.toISOString(),
    state: r.effectiveFrom > today ? "upcoming" : currentFor.get(r.itemId) === r.id ? "current" : "past",
  }));
}

/** Prices in force on a date, for every product that has one. */
export async function pricesOn(orgId: number, day: string): Promise<Record<number, number>> {
  const db = await getDb();
  const rows = await db
    .selectDistinctOn([itemPrices.itemId], { itemId: itemPrices.itemId, price: itemPrices.price })
    .from(itemPrices)
    .where(and(eq(itemPrices.orgId, orgId), lte(itemPrices.effectiveFrom, day)))
    .orderBy(itemPrices.itemId, desc(itemPrices.effectiveFrom));
  return Object.fromEntries(rows.map((r) => [r.itemId, Number(r.price)]));
}

/** Add revisions (or change a not-yet-effective one on the same date). Today or later only. */
export async function revise(me: Actor, input: z.infer<typeof ReviseInput>): Promise<void> {
  const today = todayIST();
  if (input.effectiveFrom < today) throw new ApiError(422, "past_date", "A price change can start today or later — past prices are history");
  const db = await getDb();
  const ids = input.prices.map((p) => p.itemId);
  if (new Set(ids).size !== ids.length) throw new ApiError(422, "duplicate", "A product appears twice");
  const found = await db.select({ id: items.id, type: items.itemType }).from(items).where(and(eq(items.orgId, me.orgId), inArray(items.id, ids)));
  if (found.length !== ids.length || found.some((f) => f.type !== "finished_good")) throw new ApiError(422, "bad_item", "Prices are for finished goods only");
  await db
    .insert(itemPrices)
    .values(input.prices.map((p) => ({ orgId: me.orgId, itemId: p.itemId, price: String(p.price), effectiveFrom: input.effectiveFrom, note: input.note, createdBy: me.username, updatedBy: me.username })))
    .onConflictDoUpdate({
      target: [itemPrices.itemId, itemPrices.effectiveFrom],
      set: { price: sql`excluded.price`, note: sql`excluded.note`, updatedBy: me.username, updatedAt: sql`now()` },
    });
}

/** Withdraw a scheduled (future) revision. */
export async function withdraw(me: Actor, id: number): Promise<void> {
  const db = await getDb();
  const [r] = await db.select().from(itemPrices).where(and(eq(itemPrices.id, id), eq(itemPrices.orgId, me.orgId)));
  if (!r) throw new ApiError(404, "not_found", "Price revision not found");
  if (r.effectiveFrom <= todayIST()) throw new ApiError(409, "in_force", "This price is already in force — add a new revision instead");
  await db.delete(itemPrices).where(eq(itemPrices.id, id));
}
