import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { approvalSummary } from "@/modules/approvals";

/** GET — counts for the notification bell. */
const load = guarded(null, async (_req, me) => ({ summary: await approvalSummary(me) }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
