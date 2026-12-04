import { body, handle, idParam } from "@/lib/api";
import { UnitInput, updateUnit } from "@/lib/masters";

export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/units/[id]">) => ({
  unit: await updateUnit(idParam((await ctx.params).id), await body(req, UnitInput)),
}));
