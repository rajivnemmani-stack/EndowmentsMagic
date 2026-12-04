import { body, guarded, idParam } from "@/lib/api";
import { StorageInput, updateStorage } from "@/lib/masters";

export const PUT = guarded("masters.edit", async (req, _me, ctx: RouteContext<"/api/storages/[id]">) => ({
  storage: await updateStorage(idParam((await ctx.params).id), await body(req, StorageInput)),
}));
