import { body, idParam } from "@/modules/platform";
import { guarded, updateUser, UserUpdate } from "@/modules/identity";

export const PUT = guarded("users.manage", async (req, me, ctx: RouteContext<"/api/users/[id]">) => ({
  user: await updateUser(me, idParam((await ctx.params).id), await body(req, UserUpdate)),
}));
