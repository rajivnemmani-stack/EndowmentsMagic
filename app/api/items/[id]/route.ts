import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ItemInput, deleteItem, updateItem } from "@/modules/catalog";
import { FRACTIONAL_CHECKS } from "../../_ports";

type Ctx = RouteContext<"/api/items/[id]">;

export const PUT = guarded("masters.edit", async (req, me, ctx: Ctx) => ({
  item: await updateItem(me, idParam((await ctx.params).id), await body(req, ItemInput), FRACTIONAL_CHECKS),
}));

/** Permanent delete: admin-only permission, and refused for any item used in any record. */
export const DELETE = guarded("masters.delete", async (_req, me, ctx: Ctx) => {
  await deleteItem(me, idParam((await ctx.params).id));
});
