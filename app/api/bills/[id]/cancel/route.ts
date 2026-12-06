import { atomicOnce, body, idempotencyKey, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { cancelBill, CancelBillInput } from "@/modules/billing";

/** POST {reason} — cancel a bill made by mistake: stock back, sale reversed (not once money came in). */
export const POST = guarded("billing.edit", async (req, me, ctx: RouteContext<"/api/bills/[id]/cancel">) => {
  const id = idParam((await ctx.params).id);
  const { reason } = await body(req, CancelBillInput);
  return atomicOnce(me, idempotencyKey(req), "billing.cancel", (tx) => cancelBill(tx, me, id, reason));
});
