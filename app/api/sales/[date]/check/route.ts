import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { checkClose, dayParam } from "@/modules/sales";

/** GET — products without enough recorded stock to close the day. */
const load = guarded("sales.view", async (_req, me, ctx: RouteContext<"/api/sales/[date]/check">) => ({
  shortages: await checkClose(me, dayParam((await ctx.params).date)),
}));

export async function GET(req: Request, ctx: RouteContext<"/api/sales/[date]/check">) {
  await connection();
  return load(req, ctx);
}
