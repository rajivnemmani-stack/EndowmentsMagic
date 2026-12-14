import { z } from "zod";
import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { decide } from "@/modules/approvals";
import { ACTIONS } from "../../../_approvals";

/** POST {approve, note} - final authority (or a shop's owner): approve (the change is applied) or reject (note required). decide() checks who may. */
export const POST = guarded(null, async (req, me, ctx: RouteContext<"/api/approvals/[id]/decide">) => {
  const { approve, note } = await body(req, z.object({ approve: z.boolean(), note: z.string().max(500).nullish() }));
  return { request: await decide(me, idParam((await ctx.params).id), approve, note ?? null, ACTIONS) };
});
