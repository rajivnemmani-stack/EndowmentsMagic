import { body, guarded, idParam } from "@/lib/api";
import { CategoryInput, deleteCategory, updateCategory } from "@/lib/masters";

type Ctx = RouteContext<"/api/categories/[id]">;

export const PUT = guarded("masters.edit", async (req, _me, ctx: Ctx) => ({
  category: await updateCategory(idParam((await ctx.params).id), await body(req, CategoryInput)),
}));

/** Removing a category only un-categorises its items (no history is lost); still admin-only. */
export const DELETE = guarded("masters.delete", async (_req, _me, ctx: Ctx) => {
  await deleteCategory(idParam((await ctx.params).id));
});
