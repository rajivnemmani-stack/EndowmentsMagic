import { z } from "zod";
import { AiNotConfigured, aiReadSheet } from "@/modules/capture";
import { guarded, requireUser } from "@/modules/identity";
import { ApiError, body, getOrg } from "@/modules/platform";
import { activeItems } from "@/modules/catalog";
import { getSheetById } from "@/modules/planning";

const Body = z.object({
  /** a projection sheet… */
  sheetId: z.number().int().positive().optional(),
  /** …or a daily-sales sheet (finished goods of the active entity) */
  purpose: z.enum(["projection", "sales"]).default("projection"),
  image: z
    .string()
    .regex(/^data:image\/(jpeg|png|webp);base64,/)
    .max(8_000_000),
});

/** POST /api/ocr — AI fallback for free-form sheets. Keys stay on the server. */
export const POST = guarded(null, async (req) => {
  const input = await body(req, Body, 9 * 1024 * 1024);
  const sales = input.purpose === "sales";
  const me = await requireUser(sales ? "sales.edit" : "projections.edit");
  if (!sales && !input.sheetId) throw new ApiError(400, "bad_body", "sheetId is required");
  const org = sales ? await getOrg(me.orgId) : (await getSheetById(me.orgId, input.sheetId!)).org;
  try {
    return await aiReadSheet(input.image, await activeItems(org.id), org);
  } catch (e) {
    if (e instanceof AiNotConfigured) throw new ApiError(503, "ai_not_configured", e.message);
    console.error("AI sheet reading failed", e); // details stay in the server log (may name the provider)
    throw new ApiError(502, "ai_failed", "Reading with AI failed. Try again, or type the numbers in.");
  }
});
