import "server-only";
import { eq } from "drizzle-orm";
import type { Tx } from "@/modules/platform";
import { itemPrices } from "./schema";

/**
 * Copy the whole price history with the original effective dates (sales entered for past days must
 * find the price that applied then); the new entity revises independently afterwards.
 */
export async function copyPrices(tx: Tx, fromOrg: number, toOrg: number, by: string, itemMap: Map<number, number>): Promise<void> {
  const audit = { createdBy: by, updatedBy: by };
  const prices = await tx.select().from(itemPrices).where(eq(itemPrices.orgId, fromOrg));
  if (prices.length)
    await tx.insert(itemPrices).values(prices.map((p) => ({ orgId: toOrg, itemId: itemMap.get(p.itemId)!, price: p.price, effectiveFrom: p.effectiveFrom, note: p.note, ...audit })));
}
