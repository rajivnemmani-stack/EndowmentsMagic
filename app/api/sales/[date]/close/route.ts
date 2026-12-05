import { guarded } from "@/modules/identity";
import { atomicOnce, idempotencyKey } from "@/modules/platform";
import { closeDay, dayParam } from "@/modules/sales";

/** POST — close the day: sold quantities leave stock (FEFO). Idempotent. */
export const POST = guarded("sales.close", async (req, me, ctx: RouteContext<"/api/sales/[date]/close">) => {
  const date = dayParam((await ctx.params).date);
  return atomicOnce(me, idempotencyKey(req), "sales.close", (tx) => closeDay(tx, me, date));
});
