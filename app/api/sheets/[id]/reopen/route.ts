import { z } from "zod";
import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CONTROLLED, controlled } from "../../../_approvals";

/** POST {reason} — a submitted month back to draft for corrections, after approval. */
export const POST = guarded("projections.edit", async (req, me, ctx: RouteContext<"/api/sheets/[id]/reopen">) => {
  const { reason } = await body(req, z.object({ reason: z.string().max(500).nullish() }));
  return controlled(req, me, CONTROLLED.sheetReopen, { id: idParam((await ctx.params).id) }, reason);
});
