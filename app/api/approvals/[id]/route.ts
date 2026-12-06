import { connection } from "next/server";
import { idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { getRequest } from "@/modules/approvals";

type Ctx = RouteContext<"/api/approvals/[id]">;
const load = guarded(null, async (_req, me, ctx: Ctx) => ({ request: await getRequest(me, idParam((await ctx.params).id)) }));

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}
