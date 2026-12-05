import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { UnitInput, updateUnit } from "@/modules/catalog";
import { FRACTIONAL_CHECKS } from "../../_ports";

export const PUT = guarded("masters.edit", async (req, me, ctx: RouteContext<"/api/units/[id]">) => ({
  unit: await updateUnit(me, idParam((await ctx.params).id), await body(req, UnitInput), FRACTIONAL_CHECKS),
}));
