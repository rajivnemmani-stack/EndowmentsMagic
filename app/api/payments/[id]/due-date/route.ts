import { z } from "zod";
import { body, day, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CONTROLLED, controlled } from "../../../_approvals";

/** PUT {dueDate, reason?} — agree a new due date, after approval. */
export const PUT = guarded("payments.edit", async (req, me, ctx: RouteContext<"/api/payments/[id]/due-date">) => {
  const { dueDate, reason } = await body(req, z.object({ dueDate: day, reason: z.string().max(500).nullish() }));
  return controlled(req, me, CONTROLLED.dueDateChange, { id: idParam((await ctx.params).id), dueDate }, reason);
});
