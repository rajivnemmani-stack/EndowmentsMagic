import { body, guarded, idParam } from "@/lib/api";
import { BomDraftInput, deleteDraft, saveDraft } from "@/lib/bom";

type Ctx = RouteContext<"/api/boms/[id]">;

/** PUT — save a draft (batch size, notes, full list of lines in order). */
export const PUT = guarded("bom.edit", async (req, me, ctx: Ctx) => ({
  bom: await saveDraft(me, idParam((await ctx.params).id), await body(req, BomDraftInput)),
}));

export const DELETE = guarded("bom.edit", async (_req, me, ctx: Ctx) => {
  await deleteDraft(me, idParam((await ctx.params).id));
});
