import { connection } from "next/server";
import { z } from "zod";
import { ApiError, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { listRequests } from "@/modules/approvals";

const Query = z.object({
  box: z.enum(["todo", "mine", "all"]).default("mine"),
  status: z.enum(["pending", "applying", "approved", "rejected", "withdrawn", "failed"]).optional(),
});

/** GET ?box=todo|mine|all&status= — change requests (todo = waiting for my decision). */
const load = guarded(null, async (req, me) => {
  const q = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) throw new ApiError(400, "invalid", "Bad filter");
  return { requests: await listRequests(me, q.data.box, { status: q.data.status }) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
