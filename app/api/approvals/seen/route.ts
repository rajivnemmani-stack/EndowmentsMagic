import { z } from "zod";
import { guarded } from "@/modules/identity";
import { markSeen } from "@/modules/approvals";
import { body } from "@/modules/platform";

/** no body = all; the bell sends the ones it showed */
const Input = z.object({ ids: z.array(z.number().int().positive()).max(100).nullish() }).nullish();

/** POST {ids?} - the maker has seen the decisions on their requests (all, or only the ones listed). */
export const POST = guarded(null, async (req, me) => {
  const input = await body(req, Input);
  await markSeen(me, input?.ids ?? undefined);
}, { allowSuspended: true });
