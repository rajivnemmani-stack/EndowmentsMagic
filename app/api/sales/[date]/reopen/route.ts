import { guarded } from "@/modules/identity";
import { atomicOnce, idempotencyKey } from "@/modules/platform";
import { dayParam, reopenDay } from "@/modules/sales";

/** POST — reopen a closed day: the stock it took out is put back. Idempotent. */
export const POST = guarded("sales.reopen", async (req, me, ctx: RouteContext<"/api/sales/[date]/reopen">) => {
  const date = dayParam((await ctx.params).date);
  return atomicOnce(me, idempotencyKey(req), "sales.reopen", (tx) => reopenDay(tx, me, date));
});
