import { connection, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { ApiError, errorResponse, getOrCreateSheet } from "@/lib/repo";
import { isPeriod } from "@/lib/totals";

/** GET /api/sheets?period=YYYY-MM → organization, finished goods, sheet (created as draft if new) and its lines. */
export async function GET(req: NextRequest) {
  await connection(); // always per-request (DB); also keeps Next's prerender signal out of our try/catch
  try {
    const me = await requireUser("projections.view");
    const period = req.nextUrl.searchParams.get("period") ?? "";
    if (!isPeriod(period)) throw new ApiError(400, "bad_period", "period must be YYYY-MM");
    return Response.json(await getOrCreateSheet(period, me.username));
  } catch (e) {
    return errorResponse(e);
  }
}
