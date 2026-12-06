import { z } from "zod";
import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CONTROLLED, controlled } from "../../../../_approvals";

/** POST {reason} — cancel a manual entry by posting its mirror (automatic entries follow their documents). */
export const POST = guarded("accounts.post", async (req, me, ctx: RouteContext<"/api/accounts/vouchers/[id]/reverse">) => {
  const { reason } = await body(req, z.object({ reason: z.string().trim().min(3, "Give a reason").max(200) }));
  return controlled(req, me, CONTROLLED.voucherReverse, { id: idParam((await ctx.params).id), reason }, reason);
});
