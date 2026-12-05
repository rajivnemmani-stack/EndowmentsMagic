import { atomicOnce, body, idempotencyKey } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { AdjustInput, adjust } from "@/modules/inventory";

/** Safe to retry: the Idempotency-Key header makes a repeat return the first result. */
export const POST = guarded("inventory.adjust", async (req, me) => {
  const input = await body(req, AdjustInput);
  return atomicOnce(me, idempotencyKey(req), "inventory.adjust", (tx) => adjust(tx, me, input));
});
