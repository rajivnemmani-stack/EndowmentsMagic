import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CategoryInput, deleteCategory, updateCategory } from "@/modules/catalog";

type Ctx = RouteContext<"/api/categories/[id]">;

export const PUT = guarded("masters.edit", async (req, me, ctx: Ctx) => ({
  category: await updateCategory(me, idParam((await ctx.params).id), await body(req, CategoryInput)),
}));

/** Removing a category only un-categorises its items (no history is lost); still admin-only. */
export const DELETE = guarded("masters.delete", async (_req, me, ctx: Ctx) => {
  await deleteCategory(me, idParam((await ctx.params).id));
});
