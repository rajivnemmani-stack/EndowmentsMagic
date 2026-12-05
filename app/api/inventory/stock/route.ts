import { connection } from "next/server";
import { ApiError, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { stockOverview } from "@/modules/inventory";
import type { ItemType } from "@/modules/catalog/client";

const TYPES: ItemType[] = ["finished_good", "raw_material", "packing_material"];

/** GET /api/inventory/stock?type=raw_material → one row per item. */
const load = guarded("inventory.view", async (req, me) => {
  const type = new URL(req.url).searchParams.get("type") as ItemType;
  if (!TYPES.includes(type)) throw new ApiError(400, "bad_type", "type must be finished_good, raw_material or packing_material");
  return { stock: await stockOverview(me, type) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
