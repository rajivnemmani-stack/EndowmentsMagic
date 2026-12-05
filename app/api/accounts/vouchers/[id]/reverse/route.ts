import { z } from "zod";
import { ApiError, atomicOnce, body, getDb, idempotencyKey, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { reverse } from "@/modules/finance";
import { vouchers } from "@/modules/finance/schema";
import { and, eq } from "drizzle-orm";

/** POST {reason} — cancel a manual entry by posting its mirror (automatic entries follow their documents). */
export const POST = guarded("accounts.post", async (req, me, ctx: RouteContext<"/api/accounts/vouchers/[id]/reverse">) => {
  const id = idParam((await ctx.params).id);
  const { reason } = await body(req, z.object({ reason: z.string().trim().min(3, "Give a reason").max(200) }));
  const db = await getDb();
  const [v] = await db.select().from(vouchers).where(and(eq(vouchers.id, id), eq(vouchers.orgId, me.orgId)));
  if (!v) throw new ApiError(404, "not_found", "Voucher not found");
  if (v.source !== "manual") throw new ApiError(409, "automatic", "This entry was made automatically — correct the sales day, receipt or stock record instead");
  return atomicOnce(me, idempotencyKey(req), "accounts.reverse", (tx) => reverse(tx, me, id, reason));
});
