import { body, guarded, idParam } from "@/lib/api";
import { UserUpdate, updateUser } from "@/lib/users";

export const PUT = guarded("users.manage", async (req, me, ctx: RouteContext<"/api/users/[id]">) => ({
  user: await updateUser(me, idParam((await ctx.params).id), await body(req, UserUpdate)),
}));
