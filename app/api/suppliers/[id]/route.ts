import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { SupplierInput, updateSupplier } from "@/modules/parties";

export const PUT = guarded("purchases.edit", async (req, me, ctx: RouteContext<"/api/suppliers/[id]">) => ({
  supplier: await updateSupplier(me, idParam((await ctx.params).id), await body(req, SupplierInput)),
}));
