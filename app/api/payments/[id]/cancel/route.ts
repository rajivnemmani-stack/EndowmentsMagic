import { z } from "zod";
import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CONTROLLED, controlled } from "../../../_approvals";

/** POST {reason} — cancel a due recorded by mistake (its entry is reversed), after approval. */
export const POST = guarded("payments.edit", async (req, me, ctx: RouteContext<"/api/payments/[id]/cancel">) => {
  const { reason } = await body(req, z.object({ reason: z.string().trim().min(3, "Give a reason").max(200) }));
  return controlled(req, me, CONTROLLED.dueCancel, { id: idParam((await ctx.params).id), reason }, reason);
});
