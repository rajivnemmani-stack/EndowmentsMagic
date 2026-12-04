import { connection } from "next/server";
import { guarded } from "@/lib/api";
import { periodRange, type PeriodKind } from "@/lib/dates";
import { ApiError } from "@/lib/repo";
import { runReport } from "@/lib/reports";

/** GET /api/reports/:key?kind=month|quarter|year&period=2027-01|FY2026-Q4|FY2026 */
const load = guarded("reports.view", async (req, me, ctx: RouteContext<"/api/reports/[key]">) => {
  const sp = new URL(req.url).searchParams;
  const range = periodRange((sp.get("kind") ?? "month") as PeriodKind, sp.get("period") ?? "");
  if (!range) throw new ApiError(400, "bad_period", "Pick a valid period");
  return runReport(me, (await ctx.params).key, range);
});

export async function GET(req: Request, ctx: RouteContext<"/api/reports/[key]">) {
  await connection();
  return load(req, ctx);
}
