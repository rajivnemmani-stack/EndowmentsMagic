import { atomicOnce, body, idempotencyKey } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { PlanOrdersInput, createOrdersFromPlan } from "@/modules/procurement";

/** POST — ticked plan lines → one draft purchase order per vendor. Idempotent. */
export const POST = guarded("purchases.edit", async (req, me) => {
  const input = await body(req, PlanOrdersInput);
  return atomicOnce(me, idempotencyKey(req), "purchases.plan-orders", (tx) => createOrdersFromPlan(tx, me, input));
});
