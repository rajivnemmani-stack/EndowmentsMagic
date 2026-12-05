import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { retire } from "@/modules/bom";

/** POST — stop using the active recipe (kept as an old version). */
export const POST = guarded("bom.edit", async (_req, me, ctx: RouteContext<"/api/boms/[id]/retire">) => {
  await retire(me, idParam((await ctx.params).id));
});
