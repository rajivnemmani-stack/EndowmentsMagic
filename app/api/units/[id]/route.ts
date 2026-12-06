import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { UnitInput } from "@/modules/catalog";
import { CONTROLLED, controlled } from "../../_approvals";

export const PUT = guarded("masters.edit", async (req, me, ctx: RouteContext<"/api/units/[id]">) =>
  controlled(req, me, CONTROLLED.unitUpdate, { id: idParam((await ctx.params).id), input: await body(req, UnitInput) }),
);
