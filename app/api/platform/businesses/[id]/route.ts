import { operatorOnly } from "@/modules/identity";
import { BusinessPatch, updateBusiness } from "@/modules/onboarding";
import { body, idParam } from "@/modules/platform";

/** PATCH { modules?, status? } — switch modules on or off, suspend or reactivate (platform operators only). */
export const PATCH = operatorOnly(async (req, me, ctx: RouteContext<"/api/platform/businesses/[id]">) => ({
  business: await updateBusiness(me, idParam((await ctx.params).id), await body(req, BusinessPatch)),
}));
