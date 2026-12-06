import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { CONTROLLED, controlled } from "../../../_approvals";

/** POST — stop using the active recipe (kept as an old version). */
export const POST = guarded("bom.edit", async (req, me, ctx: RouteContext<"/api/boms/[id]/retire">) => controlled(req, me, CONTROLLED.bomRetire, { id: idParam((await ctx.params).id) }));
