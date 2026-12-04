import { connection } from "next/server";
import { NO_PARAMS, guarded } from "@/lib/api";
import { reportCatalogue } from "@/lib/reports";

/** GET /api/reports → reports this role may run. */
const load = guarded("reports.view", async (_req, me) => ({ reports: reportCatalogue(me) }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
