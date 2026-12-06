import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { SupplierInput } from "@/modules/parties";
import { CONTROLLED, controlled } from "../../_approvals";

export const PUT = guarded("purchases.edit", async (req, me, ctx: RouteContext<"/api/suppliers/[id]">) =>
  controlled(req, me, CONTROLLED.vendorUpdate, { id: idParam((await ctx.params).id), input: await body(req, SupplierInput) }),
);
