import { leaveBusiness, operatorOnly } from "@/modules/identity";
import { idParam } from "@/modules/platform";

/** POST — stop working inside this business; the operator can open it again later (platform operators only). */
export const POST = operatorOnly(async (_req, me, ctx: RouteContext<"/api/platform/businesses/[id]/leave">) => leaveBusiness(me, idParam((await ctx.params).id)));
