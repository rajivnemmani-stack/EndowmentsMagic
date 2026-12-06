import { openBusiness, operatorOnly } from "@/modules/identity";
import { idParam } from "@/modules/platform";

/** POST — work inside this business (the operator is added as its Administrator) (platform operators only). */
export const POST = operatorOnly(async (_req, me, ctx: RouteContext<"/api/platform/businesses/[id]/open">) => openBusiness(me, idParam((await ctx.params).id)));
