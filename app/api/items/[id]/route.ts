import { body, handle, idParam } from "@/lib/api";
import { ItemInput, deleteItem, updateItem } from "@/lib/masters";

export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/items/[id]">) => ({
  item: await updateItem(idParam((await ctx.params).id), await body(req, ItemInput)),
}));

export const DELETE = handle(async (_req: Request, ctx: RouteContext<"/api/items/[id]">) => {
  await deleteItem(idParam((await ctx.params).id));
});
