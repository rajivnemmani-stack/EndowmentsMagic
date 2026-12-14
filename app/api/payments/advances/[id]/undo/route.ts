import { z } from "zod";
import { guarded } from "@/modules/identity";
import { undoAdvance } from "@/modules/payments";
import { atomicOnce, body, idempotencyKey, idParam } from "@/modules/platform";

const Input = z.object({ reason: z.string().trim().min(1).max(200) });

/** POST {reason} - undo money kept as a customer's advance (typed by mistake), while no bill has used it. */
export const POST = guarded("payments.edit", async (req, me, ctx: RouteContext<"/api/payments/advances/[id]/undo">) => {
  const id = idParam((await ctx.params).id);
  const { reason } = await body(req, Input);
  return atomicOnce(me, idempotencyKey(req), "payments.advance.undo", (tx) => undoAdvance(tx, me, id, reason));
});
