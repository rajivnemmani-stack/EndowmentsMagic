import { body, guarded, idParam } from "@/lib/api";
import { UnitInput, updateUnit } from "@/lib/masters";

export const PUT = guarded("masters.edit", async (req, _me, ctx: RouteContext<"/api/units/[id]">) => ({
  unit: await updateUnit(idParam((await ctx.params).id), await body(req, UnitInput)),
}));
