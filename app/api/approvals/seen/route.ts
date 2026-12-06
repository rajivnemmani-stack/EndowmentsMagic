import { guarded } from "@/modules/identity";
import { markSeen } from "@/modules/approvals";

/** POST — the maker has seen the decisions on their requests (clears their bell). */
export const POST = guarded(null, async (_req, me) => {
  await markSeen(me);
}, { allowSuspended: true });
