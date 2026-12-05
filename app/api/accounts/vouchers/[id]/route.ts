import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { ApiError, idParam } from "@/modules/platform";
import { listVouchers } from "@/modules/finance";

type Ctx = RouteContext<"/api/accounts/vouchers/[id]">;
const load = guarded("accounts.view", async (_req, me, ctx: Ctx) => {
  const [v] = await listVouchers(me.orgId, { from: "", to: "", id: idParam((await ctx.params).id) });
  if (!v) throw new ApiError(404, "not_found", "Voucher not found");
  return { voucher: v };
});

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}
