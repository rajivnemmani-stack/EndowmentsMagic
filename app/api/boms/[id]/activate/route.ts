import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { activate } from "@/modules/bom";

export const POST = guarded("bom.edit", async (_req, me, ctx: RouteContext<"/api/boms/[id]/activate">) => {
  await activate(me, idParam((await ctx.params).id));
});
