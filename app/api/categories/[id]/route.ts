import { body, handle, idParam } from "@/lib/api";
import { CategoryInput, deleteCategory, updateCategory } from "@/lib/masters";

export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/categories/[id]">) => ({
  category: await updateCategory(idParam((await ctx.params).id), await body(req, CategoryInput)),
}));

export const DELETE = handle(async (_req: Request, ctx: RouteContext<"/api/categories/[id]">) => {
  await deleteCategory(idParam((await ctx.params).id));
});
