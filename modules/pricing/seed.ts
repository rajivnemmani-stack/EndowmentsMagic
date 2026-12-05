import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { items } from "@/modules/catalog/schema";
import type { Executor } from "@/modules/platform";
import { itemPrices } from "./schema";

/** Opening selling prices by product name (demo / onboarding). Idempotent. */
export async function seedPrices(db: Executor, orgId: number, prices: Record<string, number>, effectiveFrom: string): Promise<void> {
  const names = Object.keys(prices);
  if (!names.length) return;
  const fg = await db.select({ id: items.id, name: items.name }).from(items).where(and(eq(items.orgId, orgId), eq(items.itemType, "finished_good"), inArray(items.name, names)));
  if (!fg.length) return;
  await db
    .insert(itemPrices)
    .values(fg.map((it) => ({ orgId, itemId: it.id, price: String(prices[it.name]), effectiveFrom, note: "Opening price", createdBy: "system" })))
    .onConflictDoNothing();
}
