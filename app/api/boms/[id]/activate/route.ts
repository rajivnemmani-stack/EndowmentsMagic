import { guarded, idParam } from "@/lib/api";
import { activate } from "@/lib/bom";

export const POST = guarded("bom.edit", async (_req, me, ctx: RouteContext<"/api/boms/[id]/activate">) => {
  await activate(me, idParam((await ctx.params).id));
});
