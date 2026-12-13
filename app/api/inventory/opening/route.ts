import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { addOpeningStock, listOpeningStock, OpeningStockInput } from "@/modules/inventory";
import { atomicOnce, body, idempotencyKey, NO_PARAMS } from "@/modules/platform";

const load = guarded("accounts.post", async (_req, me) => ({ entries: await listOpeningStock(me.orgId) }));

/** GET - opening stock entered so far, and whether each can still be undone. */
export async function GET(req: Request) {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load(req, NO_PARAMS);
}

/** POST - stock the business already had, with its cost (it goes into the books): the owner's job (safe to retry). */
export const POST = guarded("accounts.post", async (req, me) => {
  const input = await body(req, OpeningStockInput);
  return atomicOnce(me, idempotencyKey(req), "inventory.opening", (tx) => addOpeningStock(tx, me, input));
});
