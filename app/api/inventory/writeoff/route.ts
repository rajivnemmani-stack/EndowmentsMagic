import { atomicOnce, body, idempotencyKey } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { WriteOffInput, writeOffExpired } from "@/modules/inventory";

/** Safe to retry: the Idempotency-Key header makes a repeat return the first result. */
export const POST = guarded("inventory.adjust", async (req, me) => {
  const input = await body(req, WriteOffInput);
  return atomicOnce(me, idempotencyKey(req), "inventory.writeoff", (tx) => writeOffExpired(tx, me, input));
});
