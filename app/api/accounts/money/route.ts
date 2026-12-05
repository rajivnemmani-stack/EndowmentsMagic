import { atomicOnce, body, idempotencyKey } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { MoneyInput, postMoney } from "@/modules/finance";

/** POST — money received / paid / cash↔bank / adjustment (one balanced voucher; safe to retry). */
export const POST = guarded("accounts.post", async (req, me) => {
  const input = await body(req, MoneyInput);
  return atomicOnce(me, idempotencyKey(req), "accounts.money", (tx) => postMoney(tx, me, input));
});
