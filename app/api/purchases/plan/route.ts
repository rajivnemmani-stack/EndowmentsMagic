import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { purchasePlan } from "@/modules/procurement";

/** GET /api/purchases/plan?period=2027-01 */
const load = guarded("purchases.view", async (req, me) => ({ plan: await purchasePlan(me, new URL(req.url).searchParams.get("period") ?? "") }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
