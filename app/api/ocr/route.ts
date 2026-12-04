import type { NextRequest } from "next/server";
import { z } from "zod";
import { AiNotConfigured, aiReadSheet } from "@/lib/ocr/ai-fallback";
import { requireUser } from "@/lib/auth";
import { ApiError, activeItems, errorResponse, getSheetById } from "@/lib/repo";

const Body = z.object({
  sheetId: z.number().int().positive(),
  image: z
    .string()
    .regex(/^data:image\/(jpeg|png|webp);base64,/)
    .max(8_000_000),
});

/** POST /api/ocr — AI fallback for free-form sheets. Keys stay on the server. */
export async function POST(req: NextRequest) {
  try {
    await requireUser("projections.edit");
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "bad_body", "Send { sheetId, image: dataURL }");
    const { org } = await getSheetById(parsed.data.sheetId);
    const items = await activeItems(org.id);
    try {
      return Response.json(await aiReadSheet(parsed.data.image, items, org));
    } catch (e) {
      if (e instanceof AiNotConfigured) throw new ApiError(503, "ai_not_configured", e.message);
      throw new ApiError(502, "ai_failed", e instanceof Error ? e.message : String(e));
    }
  } catch (e) {
    return errorResponse(e);
  }
}
