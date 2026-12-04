import { body, guarded, idParam } from "@/lib/api";
import { ItemInput, deleteItem, updateItem } from "@/lib/masters";

type Ctx = RouteContext<"/api/items/[id]">;

export const PUT = guarded("masters.edit", async (req, _me, ctx: Ctx) => ({
  item: await updateItem(idParam((await ctx.params).id), await body(req, ItemInput)),
}));

/** Permanent delete: admin-only permission, and refused for any item used in a projection. */
export const DELETE = guarded("masters.delete", async (_req, _me, ctx: Ctx) => {
  await deleteItem(idParam((await ctx.params).id));
});
