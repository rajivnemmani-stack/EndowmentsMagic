import { connection } from "next/server";
import { NO_PARAMS, guarded } from "@/lib/api";
import { listLots } from "@/lib/inventory";

/** GET /api/inventory/lots?itemId=5 | ?expired=1 → lots with stock (earliest expiry first). */
const load = guarded("inventory.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const itemId = Number(sp.get("itemId")) || undefined;
  return { lots: await listLots(me, { itemId, expiredOnly: sp.get("expired") === "1" }) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
