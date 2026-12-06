import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CategoryInput } from "@/modules/catalog";
import { CONTROLLED, controlled } from "../../_approvals";

type Ctx = RouteContext<"/api/categories/[id]">;

export const PUT = guarded("masters.edit", async (req, me, ctx: Ctx) =>
  controlled(req, me, CONTROLLED.categoryUpdate, { id: idParam((await ctx.params).id), input: await body(req, CategoryInput) }),
);

/** Removing a category only un-categorises its items (no history is lost). */
export const DELETE = guarded("masters.delete", async (req, me, ctx: Ctx) => controlled(req, me, CONTROLLED.categoryDelete, { id: idParam((await ctx.params).id) }));
