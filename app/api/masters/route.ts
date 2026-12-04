import { connection } from "next/server";
import { NO_PARAMS, guarded } from "@/lib/api";
import { itemsForAdmin } from "@/lib/masters";

const load = guarded("masters.view", () => itemsForAdmin());

/** GET /api/masters — everything the master-data screens need in one call. */
export async function GET(req: Request) {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load(req, NO_PARAMS);
}
