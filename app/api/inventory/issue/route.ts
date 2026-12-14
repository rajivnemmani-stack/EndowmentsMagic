import { atomicOnce, body, idempotencyKey } from "@/modules/platform";
import { businessKind, guarded } from "@/modules/identity";
import { IssueInput, issue } from "@/modules/inventory";
import { CONTROLLED, controlled } from "../../_approvals";

/**
 * Safe to retry: the Idempotency-Key header makes a repeat return the first result.
 * A shop's staff marking stock damaged waits for the owner's OK (202); the owner's applies at once.
 */
export const POST = guarded("inventory.move", async (req, me) => {
  const input = await body(req, IssueInput);
  if (businessKind(me.tenant.modules) === "trade") return controlled(req, me, CONTROLLED.stockDamaged, { ...input, by: me.displayName });
  return atomicOnce(me, idempotencyKey(req), "inventory.issue", (tx) => issue(tx, me, input));
});
