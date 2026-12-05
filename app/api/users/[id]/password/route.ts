import { body, idParam } from "@/modules/platform";
import { guarded, PasswordReset, resetPassword } from "@/modules/identity";

/** Admin sets a temporary password (also unlocks the account and signs that user out). */
export const POST = guarded("users.manage", async (req, me, ctx: RouteContext<"/api/users/[id]/password">) => ({
  user: await resetPassword(me, idParam((await ctx.params).id), await body(req, PasswordReset)),
}));
