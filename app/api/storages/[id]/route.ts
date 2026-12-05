import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { StorageInput, updateStorage } from "@/modules/catalog";

export const PUT = guarded("masters.edit", async (req, me, ctx: RouteContext<"/api/storages/[id]">) => ({
  storage: await updateStorage(me, idParam((await ctx.params).id), await body(req, StorageInput)),
}));
