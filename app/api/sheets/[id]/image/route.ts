import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { ApiError, idParam, imageResponse, saveImage } from "@/modules/platform";
import { getSheetById, setSourceImage } from "@/modules/planning";

type Ctx = RouteContext<"/api/sheets/[id]/image">;

/** POST (image body) — the photographed paper sheet is kept with the projection for audit. */
export const POST = guarded("projections.edit", async (req, me, ctx: Ctx) => {
  const { sheet } = await getSheetById(me.orgId, idParam((await ctx.params).id));
  if (sheet.status !== "draft") throw new ApiError(409, "submitted", "Sheet is already submitted");
  await setSourceImage(sheet.id, await saveImage(req, `sheet-${sheet.id}`));
});

const load = guarded("projections.view", async (_req, me, ctx: Ctx) => {
  const { sheet } = await getSheetById(me.orgId, idParam((await ctx.params).id));
  if (!sheet.sourceImagePath) throw new ApiError(404, "no_image", "No image");
  return imageResponse(sheet.sourceImagePath);
});

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}

/** Detach the photo from a draft (the file itself is kept on disk for audit). */
export const DELETE = guarded("projections.edit", async (_req, me, ctx: Ctx) => {
  const { sheet } = await getSheetById(me.orgId, idParam((await ctx.params).id));
  if (sheet.status !== "draft") throw new ApiError(409, "submitted", "Sheet is already submitted");
  await setSourceImage(sheet.id, null);
});
