import { connection, type NextRequest } from "next/server";
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { DATA_DIR } from "@/db";
import { requireUser } from "@/lib/auth";
import { ApiError, errorResponse, getSheetById, setSourceImage } from "@/lib/repo";

const UPLOADS = path.join(DATA_DIR, "uploads");
const MAX_BYTES = 10 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * The photographed paper sheet is kept with the projection for audit.
 * MVP stores files under ./.data/uploads; swap for S3/Supabase Storage in production.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/image">) {
  try {
    await requireUser("projections.edit");
    const { sheet } = await getSheetById(Number((await ctx.params).id));
    if (sheet.status !== "draft") throw new ApiError(409, "submitted", "Sheet is already submitted");
    const type = req.headers.get("content-type") ?? "";
    const ext = EXT[type];
    if (!ext) throw new ApiError(415, "bad_type", "Upload a JPEG, PNG or WebP image");
    const buf = Buffer.from(await req.arrayBuffer());
    if (!buf.length || buf.length > MAX_BYTES) throw new ApiError(413, "too_big", "Image must be under 10 MB");
    await mkdir(UPLOADS, { recursive: true });
    const file = `sheet-${sheet.id}-${Date.now()}.${ext}`;
    await writeFile(path.join(UPLOADS, file), buf);
    await setSourceImage(sheet.id, file);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/image">) {
  await connection();
  try {
    await requireUser("projections.view");
    const { sheet } = await getSheetById(Number((await ctx.params).id));
    if (!sheet.sourceImagePath) throw new ApiError(404, "no_image", "No image");
    const file = path.basename(sheet.sourceImagePath);
    const data = await readFile(path.join(UPLOADS, file));
    const ext = path.extname(file).slice(1);
    const type = Object.keys(EXT).find((k) => EXT[k] === ext) ?? "application/octet-stream";
    return new Response(data, { headers: { "content-type": type, "cache-control": "private, max-age=0" } });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Detach the photo from a draft (the file itself is kept on disk for audit). */
export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/image">) {
  try {
    await requireUser("projections.edit");
    const { sheet } = await getSheetById(Number((await ctx.params).id));
    if (sheet.status !== "draft") throw new ApiError(409, "submitted", "Sheet is already submitted");
    await setSourceImage(sheet.id, null);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
