import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { customerStatement } from "@/modules/billing";

type Ctx = RouteContext<"/api/bills/customers/[id]">;

/** GET — a customer's statement: open bills oldest first, and the money received. */
const load = guarded("billing.view", async (_req, me, ctx: Ctx) => ({ statement: await customerStatement(me.orgId, idParam((await ctx.params).id)) }));

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}
