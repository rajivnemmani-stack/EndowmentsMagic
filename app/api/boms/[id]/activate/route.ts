import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { CONTROLLED, controlled } from "../../../_approvals";

export const POST = guarded("bom.edit", async (req, me, ctx: RouteContext<"/api/boms/[id]/activate">) => controlled(req, me, CONTROLLED.bomActivate, { id: idParam((await ctx.params).id) }));
