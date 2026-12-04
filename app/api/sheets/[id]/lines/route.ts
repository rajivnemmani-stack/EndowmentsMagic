import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ApiError, errorResponse, saveLines } from "@/lib/repo";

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
export async function PUT(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/lines">) {
  try {
    const me = await requireUser("projections.edit");
    const id = Number((await ctx.params).id);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "bad_body", parsed.error.message);
    return Response.json({ sheet: await saveLines(id, parsed.data.lines, me.username) });
  } catch (e) {
    return errorResponse(e);
  }
}
