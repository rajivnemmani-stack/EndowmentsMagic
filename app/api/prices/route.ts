import { connection } from "next/server";
import { ApiError, body, idempotencyKey, NO_PARAMS, replayable } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ReviseInput, priceHistory, revise } from "@/modules/pricing";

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
export const POST = guarded("prices.edit", async (req, me) => {
  const input = await body(req, ReviseInput);
  return replayable(me, idempotencyKey(req), "prices.revise", async () => {
    await revise(me, input);
    return { ok: true };
  });
});
