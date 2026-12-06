import { atomicOnce, body, idempotencyKey, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { SettleInput, settleDue } from "@/modules/payments";

/** POST — money paid / received against a due (part or full). */
export const POST = guarded("payments.edit", async (req, me, ctx: RouteContext<"/api/payments/[id]/settle">) => {
  const id = idParam((await ctx.params).id);
  const input = await body(req, SettleInput);
  return atomicOnce(me, idempotencyKey(req), "payments.settle", (tx) => settleDue(tx, me, id, input));
});
