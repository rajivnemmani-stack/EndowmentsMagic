import { z } from "zod";
import { guarded } from "@/modules/identity";
import { body, idParam } from "@/modules/platform";
import { saveLines } from "@/modules/planning";

const Body = z.object({
  lines: z
    .array(
      z.object({
        itemId: z.number().int().positive(),
        qty: z.number(),
        source: z.enum(["manual", "form_ocr", "ai_ocr"]),
        confidence: z.number().min(0).max(1).nullable(),
        needsReview: z.boolean(),
      }),
    )
    .max(500),
});

/** PUT /api/sheets/:id/lines — autosave the full list (display order, top first). */
export const PUT = guarded("projections.edit", async (req, me, ctx: RouteContext<"/api/sheets/[id]/lines">) => ({
  sheet: await saveLines(me, idParam((await ctx.params).id), (await body(req, Body)).lines),
}));
