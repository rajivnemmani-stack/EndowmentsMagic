import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { submitSheet } from "@/modules/planning";

/** POST /api/sheets/:id/submit — locks the sheet. Refused while any row still needs review. */
export const POST = guarded("projections.submit", async (_req, me, ctx: RouteContext<"/api/sheets/[id]/submit">) => ({
  sheet: await submitSheet(me, idParam((await ctx.params).id)),
}));
