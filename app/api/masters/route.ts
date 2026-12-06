import { connection } from "next/server";
import { ApiError, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { itemsForAdmin } from "@/modules/catalog";

/** Any module that shows item names may read master data; changing it needs masters.edit. */
const READERS = ["masters.view", "bom.view", "inventory.view", "projections.view", "reports.view", "sales.view", "purchases.view", "billing.view"] as const;

const load = guarded(null, async (_req, me) => {
  if (!READERS.some((p) => me.permissions.has(p))) throw new ApiError(403, "forbidden", "Your role does not allow this");
  return itemsForAdmin(me);
});

/** GET /api/masters — items (all types), units, categories, storage locations. */
export async function GET(req: Request) {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load(req, NO_PARAMS);
}
