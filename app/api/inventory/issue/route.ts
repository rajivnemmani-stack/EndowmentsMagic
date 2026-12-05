import { atomicOnce, body, idempotencyKey } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { IssueInput, issue } from "@/modules/inventory";

/** Safe to retry: the Idempotency-Key header makes a repeat return the first result. */
export const POST = guarded("inventory.move", async (req, me) => {
  const input = await body(req, IssueInput);
  return atomicOnce(me, idempotencyKey(req), "inventory.issue", (tx) => issue(tx, me, input));
});
