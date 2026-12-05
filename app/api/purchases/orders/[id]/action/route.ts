import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { PoActionInput, poAction } from "@/modules/procurement";

/** POST {action: ordered | cancel | close | delete} */
export const POST = guarded("purchases.edit", async (req, me, ctx: RouteContext<"/api/purchases/orders/[id]/action">) => {
  const { action } = await body(req, PoActionInput);
  return { order: await poAction(me, idParam((await ctx.params).id), action) };
});
