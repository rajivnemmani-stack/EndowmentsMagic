import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { listLots } from "@/modules/inventory";

/** GET /api/inventory/lots?itemId=5 | ?expired=1 | ?type=finished_good → lots (batches) with stock, earliest expiry first. */
const load = guarded("inventory.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const itemId = Number(sp.get("itemId")) || undefined;
  const t = sp.get("type");
  const type = t === "finished_good" || t === "raw_material" || t === "packing_material" ? t : undefined;
  return { lots: await listLots(me, { itemId, expiredOnly: sp.get("expired") === "1", type }) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
