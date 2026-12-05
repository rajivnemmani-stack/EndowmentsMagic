import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { reportCatalogue } from "@/modules/insights";

/** GET /api/reports → reports this role may run. */
const load = guarded("reports.view", async (_req, me) => ({ reports: reportCatalogue(me) }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
