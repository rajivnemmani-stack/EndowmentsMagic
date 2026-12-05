import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { ApiError, NO_PARAMS } from "@/modules/platform";
import { getOrCreateSheet } from "@/modules/planning";
import { isPeriod } from "@/modules/planning/client";

/** GET /api/sheets?period=YYYY-MM → organization, finished goods, sheet (created as draft if new) and its lines. */
const load = guarded("projections.view", async (req, me) => {
  const period = new URL(req.url).searchParams.get("period") ?? "";
  if (!isPeriod(period)) throw new ApiError(400, "bad_period", "period must be YYYY-MM");
  return getOrCreateSheet(me, period);
});

export async function GET(req: Request) {
  await connection(); // always per-request (DB); keeps Next's prerender signal out of the handler's try/catch
  return load(req, NO_PARAMS);
}
