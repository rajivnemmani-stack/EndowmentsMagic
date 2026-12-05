import { atomicOnce, body, idempotencyKey } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ProduceInput, produce } from "@/modules/inventory";

/** Safe to retry: the Idempotency-Key header makes a repeat return the first result. */
export const POST = guarded("inventory.move", async (req, me) => {
  const input = await body(req, ProduceInput);
  return atomicOnce(me, idempotencyKey(req), "inventory.produce", (tx) => produce(tx, me, input));
});
