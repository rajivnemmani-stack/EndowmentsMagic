import { ApiError, atomicOnce, body, idempotencyKey, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CustomerPaymentInput, receiveFromCustomer } from "@/modules/payments";

const Input = CustomerPaymentInput.omit({ clientId: true });

/** POST — money from a customer: spread over the oldest bills first, or over the bills named (dueIds, in that order). */
export const POST = guarded("payments.edit", async (req, me, ctx: RouteContext<"/api/bills/customers/[id]/receive">) => {
  const clientId = idParam((await ctx.params).id);
  const input = await body(req, Input);
  if (!(input.amount > 0)) throw new ApiError(422, "invalid", "Enter the amount");
  return atomicOnce(me, idempotencyKey(req), "payments.customer", (tx) => receiveFromCustomer(tx, me, { ...input, clientId }));
});
