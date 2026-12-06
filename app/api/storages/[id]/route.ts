import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { StorageInput } from "@/modules/catalog";
import { CONTROLLED, controlled } from "../../_approvals";

export const PUT = guarded("masters.edit", async (req, me, ctx: RouteContext<"/api/storages/[id]">) =>
  controlled(req, me, CONTROLLED.storageUpdate, { id: idParam((await ctx.params).id), input: await body(req, StorageInput) }),
);
