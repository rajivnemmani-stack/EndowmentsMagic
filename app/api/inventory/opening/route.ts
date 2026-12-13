import { guarded } from "@/modules/identity";
import { addOpeningStock, OpeningStockInput } from "@/modules/inventory";
import { atomicOnce, body, idempotencyKey } from "@/modules/platform";

/** POST — stock the business already had, with its cost (it goes into the books): the owner's job (safe to retry). */
export const POST = guarded("accounts.post", async (req, me) => {
  const input = await body(req, OpeningStockInput);
  return atomicOnce(me, idempotencyKey(req), "inventory.opening", (tx) => addOpeningStock(tx, me, input));
});
