import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { CONTROLLED, controlled } from "../../_approvals";

/** DELETE — withdraw a scheduled (future) price revision. */
export const DELETE = guarded("prices.edit", async (req, me, ctx: RouteContext<"/api/prices/[id]">) => controlled(req, me, CONTROLLED.priceWithdraw, { id: idParam((await ctx.params).id) }));
