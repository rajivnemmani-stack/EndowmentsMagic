import { connection } from "next/server";
import { z } from "zod";
import { NO_PARAMS, body, guarded } from "@/lib/api";
import { bomSummaries, bomsForItem, createDraft } from "@/lib/bom";
import { ApiError } from "@/lib/repo";

/** GET /api/boms → summary per product; GET /api/boms?itemId=5 → that product's versions. */
const load = guarded("bom.view", async (req, me) => {
  const raw = new URL(req.url).searchParams.get("itemId");
  if (!raw) return { summaries: await bomSummaries(me) };
  const itemId = Number(raw);
  if (!Number.isInteger(itemId) || itemId <= 0) throw new ApiError(400, "bad_id", "Bad itemId");
  return { versions: await bomsForItem(me, itemId) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST /api/boms { itemId, fromBomId? } → new draft version (or the existing draft). */
export const POST = guarded("bom.edit", async (req, me) => {
  const { itemId, fromBomId } = await body(req, z.object({ itemId: z.number().int().positive(), fromBomId: z.number().int().positive().optional() }));
  return { bom: await createDraft(me, itemId, fromBomId) };
});
