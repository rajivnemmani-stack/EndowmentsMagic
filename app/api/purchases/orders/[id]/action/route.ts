import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { PoActionInput } from "@/modules/procurement";
import { CONTROLLED, controlled } from "../../../../_approvals";

/** POST {action: ordered | cancel | close | delete} — cancelling / closing a sent order needs approval. */
export const POST = guarded("purchases.edit", async (req, me, ctx: RouteContext<"/api/purchases/orders/[id]/action">) => {
  const { action } = await body(req, PoActionInput);
  return controlled(req, me, CONTROLLED.poStatus, { id: idParam((await ctx.params).id), action });
});
