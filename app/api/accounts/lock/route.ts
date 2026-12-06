import { z } from "zod";
import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CONTROLLED, controlled } from "../../_approvals";

/** POST {upTo: YYYY-MM-DD | null, reason?} — lock the books up to a date; opening locked days needs approval. */
export const POST = guarded("accounts.close", async (req, me) => {
  const { upTo, reason } = await body(req, z.object({ upTo: z.string().nullable(), reason: z.string().max(500).nullish() }));
  return controlled(req, me, CONTROLLED.booksLock, { upTo }, reason);
});
