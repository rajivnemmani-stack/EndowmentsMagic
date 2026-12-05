import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DATA_DIR } from "./db";
import { ApiError } from "./errors";

/**
 * Request bodies and uploaded photos, with hard limits (a huge or endless body can't exhaust memory).
 * Photos are stored under ./.data/uploads (swap for object storage in production) and their type
 * is taken from the file's own first bytes, never from what the browser claims.
 */
const UPLOADS = path.join(DATA_DIR, "uploads");
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** The body as bytes, refusing more than `max` (checked while reading, not after). */
export async function readBody(req: Request, max: number): Promise<Buffer> {
  const tooBig = new ApiError(413, "too_big", `Too large (limit ${Math.round(max / 1024 / 1024) || 1} MB)`);
  if (Number(req.headers.get("content-length") ?? 0) > max) throw tooBig;
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw tooBig;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;
type Ext = keyof typeof TYPES;

function sniff(b: Buffer): Ext | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

/** Save the photo in the request body; returns its stored file name (e.g. "sales-3-2026-12-04-1733….jpg"). */
export async function saveImage(req: Request, name: string): Promise<string> {
  const buf = await readBody(req, MAX_IMAGE_BYTES);
  const ext = sniff(buf);
  if (!ext) throw new ApiError(415, "bad_type", "Upload a JPEG, PNG or WebP photo");
  await mkdir(UPLOADS, { recursive: true });
  const file = `${name.replace(/[^A-Za-z0-9-]/g, "")}-${Date.now()}.${ext}`;
  await writeFile(path.join(UPLOADS, file), buf);
  return file;
}

/** Serve a stored photo (only by its bare file name — no paths). */
export async function imageResponse(file: string): Promise<Response> {
  const name = path.basename(file);
  const ext = path.extname(name).slice(1) as Ext;
  if (!(ext in TYPES)) throw new ApiError(404, "no_image", "No image");
  const data = await readFile(path.join(UPLOADS, name)).catch(() => null);
  if (!data) throw new ApiError(404, "no_image", "No image");
  return new Response(new Uint8Array(data), { headers: { "content-type": TYPES[ext], "cache-control": "private, max-age=0", "x-content-type-options": "nosniff" } });
}
