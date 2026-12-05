import { connection } from "next/server";
import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { PoInput, getPo, updatePo } from "@/modules/procurement";

type Ctx = RouteContext<"/api/purchases/orders/[id]">;
const load = guarded("purchases.view", async (_req, me, ctx: Ctx) => ({ order: await getPo(me, idParam((await ctx.params).id)) }));

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}

export const PUT = guarded("purchases.edit", async (req, me, ctx: Ctx) => ({ order: await updatePo(me, idParam((await ctx.params).id), await body(req, PoInput)) }));
