import { connection } from "next/server";
import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { PoInput, getPo } from "@/modules/procurement";
import { CONTROLLED, controlled } from "../../../_approvals";

type Ctx = RouteContext<"/api/purchases/orders/[id]">;
const load = guarded("purchases.view", async (_req, me, ctx: Ctx) => ({ order: await getPo(me, idParam((await ctx.params).id)) }));

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}

/** PUT — a draft changes at once; a sent order's date / notes change after approval. */
export const PUT = guarded("purchases.edit", async (req, me, ctx: Ctx) => controlled(req, me, CONTROLLED.poUpdate, { id: idParam((await ctx.params).id), input: await body(req, PoInput) }));
