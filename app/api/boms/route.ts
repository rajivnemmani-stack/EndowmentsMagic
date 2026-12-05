import { connection } from "next/server";
import { z } from "zod";
import { ApiError, body, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { bomSummaries, bomsForItem, createDraft } from "@/modules/bom";
import { RECIPE_RUNS } from "../_ports";

/** GET /api/boms → summary per product; GET /api/boms?itemId=5 → that product's versions. */
const load = guarded("bom.view", async (req, me) => {
  const raw = new URL(req.url).searchParams.get("itemId");
  if (!raw) return { summaries: await bomSummaries(me) };
  const itemId = Number(raw);
  if (!Number.isInteger(itemId) || itemId <= 0) throw new ApiError(400, "bad_id", "Bad itemId");
  return { versions: await bomsForItem(me, itemId, RECIPE_RUNS) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST /api/boms { itemId, fromBomId? } → new draft version (or the existing draft). */
export const POST = guarded("bom.edit", async (req, me) => {
  const { itemId, fromBomId } = await body(req, z.object({ itemId: z.number().int().positive(), fromBomId: z.number().int().positive().optional() }));
  return { bom: await createDraft(me, itemId, RECIPE_RUNS, fromBomId) };
});
