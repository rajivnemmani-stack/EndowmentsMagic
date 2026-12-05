import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { getGrn } from "@/modules/procurement";

type Ctx = RouteContext<"/api/purchases/receipts/[id]">;
const load = guarded("purchases.view", async (_req, me, ctx: Ctx) => ({ receipt: await getGrn(me, idParam((await ctx.params).id)) }));

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}
