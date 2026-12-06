import { z } from "zod";
import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { dayParam } from "@/modules/sales";
import { CONTROLLED, controlled } from "../../../_approvals";

/** POST {reason} — reopen a closed day (stock put back, takings withdrawn), after approval. */
export const POST = guarded("sales.reopen", async (req, me, ctx: RouteContext<"/api/sales/[date]/reopen">) => {
  const date = dayParam((await ctx.params).date);
  const { reason } = await body(req, z.object({ reason: z.string().max(500).nullish() }));
  return controlled(req, me, CONTROLLED.salesReopen, { date }, reason);
});
