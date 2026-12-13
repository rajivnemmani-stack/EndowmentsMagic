import { guarded } from "@/modules/identity";
import { undoOpeningStock } from "@/modules/inventory";
import { atomicOnce, idempotencyKey } from "@/modules/platform";

/** POST - take back an opening stock entered by mistake, while none of it was used (safe to retry). */
export const POST = guarded("accounts.post", async (req, me, ctx: RouteContext<"/api/inventory/opening/[doc]/undo">) => {
  const doc = decodeURIComponent((await ctx.params).doc);
  return atomicOnce(me, idempotencyKey(req), "inventory.opening_undo", (tx) => undoOpeningStock(tx, me, doc));
});
