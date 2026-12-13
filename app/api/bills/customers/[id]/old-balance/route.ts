import { atomicOnce, body, idempotencyKey, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { OldBalanceInput, recordOldBalance } from "@/modules/payments";

/** POST - what the customer already owed before the app; it goes into the books, so it is the owner's job (safe to retry). */
export const POST = guarded("accounts.post", async (req, me, ctx: RouteContext<"/api/bills/customers/[id]/old-balance">) => {
  const clientId = idParam((await ctx.params).id);
  const input = await body(req, OldBalanceInput);
  return atomicOnce(me, idempotencyKey(req), "payments.old_balance", (tx) => recordOldBalance(tx, me, clientId, input));
});
