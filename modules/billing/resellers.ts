import "server-only";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { itemFacts } from "@/modules/catalog";
import { clientsById } from "@/modules/parties";
import { ApiError, assertNotFuture, day, type Executor, getDb, optionalText, stockQty } from "@/modules/platform";
import { r2 } from "@/modules/platform/client";
import { resellerSales } from "./schema";
import type { ResellerSaleDTO } from "./types";

/**
 * What resellers tell us they sold to their own buyers (who, where, what, at what price).
 * Insight only: our stock and books already moved when we billed the reseller.
 */
export const ResellerSaleInput = z
  .object({
    resellerId: z.number().int().positive(),
    soldOn: day,
    buyerName: z.string().trim().min(1, "Who bought it?").max(120),
    place: optionalText(120),
    itemId: z.number().int().positive().nullish().transform((v) => v ?? null),
    itemText: optionalText(120),
    qty: stockQty,
    rate: z.number().min(0).max(10_000_000).nullish().transform((v) => v ?? null),
  })
  .refine((v) => v.itemId !== null || !!v.itemText, { message: "Say what was sold", path: ["itemId"] });

/** by: who recorded it (a user, or "whatsapp:<phone>" when the reseller reported it). */
export async function recordResellerSale(db: Executor, orgId: number, by: string, input: z.infer<typeof ResellerSaleInput>, source: "app" | "whatsapp" = "app"): Promise<{ id: number }> {
  assertNotFuture(input.soldOn);
  const r = (await clientsById(db, orgId, [input.resellerId])).get(input.resellerId);
  if (!r || !r.isReseller) throw new ApiError(422, "not_reseller", "Pick a customer marked as a reseller");
  if (input.itemId !== null && !(await itemFacts(db, orgId, { ids: [input.itemId] })).length) throw new ApiError(422, "bad_item", "Item not found");
  const [row] = await db
    .insert(resellerSales)
    .values({ orgId, resellerId: input.resellerId, soldOn: input.soldOn, buyerName: input.buyerName, place: input.place, itemId: input.itemId, itemText: input.itemText, qty: String(input.qty), rate: input.rate === null ? null : String(input.rate), source, createdBy: by })
    .returning({ id: resellerSales.id });
  return { id: row.id };
}

export async function listResellerSales(orgId: number, f: { resellerId?: number; from?: string; to?: string } = {}): Promise<ResellerSaleDTO[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(resellerSales)
    .where(and(eq(resellerSales.orgId, orgId), f.resellerId ? eq(resellerSales.resellerId, f.resellerId) : undefined, f.from ? gte(resellerSales.soldOn, f.from) : undefined, f.to ? lte(resellerSales.soldOn, f.to) : undefined))
    .orderBy(desc(resellerSales.soldOn), desc(resellerSales.id))
    .limit(1000);
  const [people, items] = await Promise.all([
    clientsById(db, orgId, rows.map((r) => r.resellerId)),
    itemFacts(db, orgId, { ids: [...new Set(rows.flatMap((r) => (r.itemId ? [r.itemId] : [])))] }),
  ]);
  const name = new Map(items.map((i) => [i.id, i.name]));
  return rows.map((r) => ({
    id: r.id,
    resellerId: r.resellerId,
    resellerName: people.get(r.resellerId)?.name ?? "",
    soldOn: r.soldOn,
    buyerName: r.buyerName,
    place: r.place,
    itemId: r.itemId,
    itemName: (r.itemId ? name.get(r.itemId) : null) ?? r.itemText ?? "",
    qty: Number(r.qty),
    rate: r.rate === null ? null : Number(r.rate),
    amount: r.rate === null ? null : r2(Number(r.qty) * Number(r.rate)),
    source: r.source,
    createdBy: r.createdBy,
  }));
}
