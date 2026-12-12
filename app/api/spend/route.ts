import { connection } from "next/server";
import { recordSpend, SpendInput, spendOverview } from "@/modules/finance";
import { guarded } from "@/modules/identity";
import { atomicOnce, body, idempotencyKey, NO_PARAMS } from "@/modules/platform";
import { todayIST } from "@/modules/platform/client";

const load = guarded("accounts.view", async (req, me) => {
  const today = todayIST();
  return spendOverview(me, new URL(req.url).searchParams.get("month") ?? today.slice(0, 7), today);
});

/** GET ?month=YYYY-MM — money spent that month (vendors paid, running costs) and what is owed to vendors today. */
export async function GET(req: Request) {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load(req, NO_PARAMS);
}

/** POST — money paid out: a vendor, or a running cost; cash or online (safe to retry). */
export const POST = guarded("accounts.post", async (req, me) => {
  const input = await body(req, SpendInput);
  return atomicOnce(me, idempotencyKey(req), "finance.spend", (tx) => recordSpend(tx, me, input));
});
