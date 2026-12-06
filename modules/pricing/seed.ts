import "server-only";
import { itemFacts } from "@/modules/catalog";
import type { Executor } from "@/modules/platform";
import { itemPrices } from "./schema";

/** Opening selling prices by product name (demo / onboarding). Idempotent. */
/** groupId: prices for one customer group (null = the standard price). */
export async function seedPrices(db: Executor, orgId: number, prices: Record<string, number>, effectiveFrom: string, groupId: number | null = null): Promise<void> {
  const names = Object.keys(prices);
  if (!names.length) return;
  const fg = await itemFacts(db, orgId, { type: "finished_good", names });
  if (!fg.length) return;
  await db
    .insert(itemPrices)
    .values(fg.map((it) => ({ orgId, itemId: it.id, groupId, price: String(prices[it.name]), effectiveFrom, note: "Opening price", createdBy: "system" })))
    .onConflictDoNothing();
}
