import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ItemInput } from "@/modules/catalog";
import { CONTROLLED, controlled } from "../../_approvals";

type Ctx = RouteContext<"/api/items/[id]">;

export const PUT = guarded("masters.edit", async (req, me, ctx: Ctx) =>
  controlled(req, me, CONTROLLED.itemUpdate, { id: idParam((await ctx.params).id), input: await body(req, ItemInput) }),
);

/** Permanent delete: refused for any item used in any record. */
export const DELETE = guarded("masters.delete", async (req, me, ctx: Ctx) => controlled(req, me, CONTROLLED.itemDelete, { id: idParam((await ctx.params).id) }));
