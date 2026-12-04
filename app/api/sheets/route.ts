import { connection, type NextRequest } from "next/server";
import { ApiError, errorResponse, getOrCreateSheet } from "@/lib/repo";
import { isPeriod } from "@/lib/totals";

/** GET /api/sheets?period=YYYY-MM → temple, item master, sheet (created as draft if new) and its lines. */
export async function GET(req: NextRequest) {
  await connection(); // always per-request (DB); also keeps Next's prerender signal out of our try/catch
  try {
    const period = req.nextUrl.searchParams.get("period") ?? "";
    if (!isPeriod(period)) throw new ApiError(400, "bad_period", "period must be YYYY-MM");
    return Response.json(await getOrCreateSheet(period));
  } catch (e) {
    return errorResponse(e);
  }
}
