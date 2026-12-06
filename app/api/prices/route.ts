import { connection } from "next/server";
import { ApiError, body, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ReviseInput, priceHistory } from "@/modules/pricing";
import { CONTROLLED, controlled } from "../_approvals";

const load = guarded(null, async (_req, me) => {
  if (!me.permissions.has("masters.view") && !me.permissions.has("sales.view")) throw new ApiError(403, "forbidden", "Your role does not allow this");
  return { revisions: await priceHistory(me) };
});

/** GET — all price revisions of the active entity. */
export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — new price(s) from a date. */
export const POST = guarded("prices.edit", async (req, me) => controlled(req, me, CONTROLLED.priceRevise, await body(req, ReviseInput)));
