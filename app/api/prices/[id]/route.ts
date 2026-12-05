import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { withdraw } from "@/modules/pricing";

/** DELETE — withdraw a scheduled (future) price revision. */
export const DELETE = guarded("prices.edit", async (_req, me, ctx: RouteContext<"/api/prices/[id]">) => {
  await withdraw(me, idParam((await ctx.params).id));
});
