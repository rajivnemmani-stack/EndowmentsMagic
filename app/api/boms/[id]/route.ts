import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { BomDraftInput, deleteBom, saveDraft } from "@/modules/bom";
import { RECIPE_RUNS } from "../../_ports";

type Ctx = RouteContext<"/api/boms/[id]">;

/** PUT — save a draft (batch size, notes, full list of lines in order). */
export const PUT = guarded("bom.edit", async (req, me, ctx: Ctx) => ({
  bom: await saveDraft(me, idParam((await ctx.params).id), await body(req, BomDraftInput), RECIPE_RUNS),
}));

/** DELETE — drafts always; other versions only if never used in production. */
export const DELETE = guarded("bom.edit", async (_req, me, ctx: Ctx) => {
  await deleteBom(me, idParam((await ctx.params).id), RECIPE_RUNS);
});
