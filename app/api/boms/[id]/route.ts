import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { BomDraftInput, saveDraft } from "@/modules/bom";
import { RECIPE_RUNS } from "../../_ports";
import { CONTROLLED, controlled } from "../../_approvals";

type Ctx = RouteContext<"/api/boms/[id]">;

/** PUT — save a draft (batch size, notes, full list of lines in order). Drafts change nothing final. */
export const PUT = guarded("bom.edit", async (req, me, ctx: Ctx) => ({
  bom: await saveDraft(me, idParam((await ctx.params).id), await body(req, BomDraftInput), RECIPE_RUNS),
}));

/** DELETE — drafts at once; other versions (only if never used in production) after approval. */
export const DELETE = guarded("bom.edit", async (req, me, ctx: Ctx) => controlled(req, me, CONTROLLED.bomDelete, { id: idParam((await ctx.params).id) }));
