import { body, guarded, idParam } from "@/lib/api";
import { PasswordReset, resetPassword } from "@/lib/users";

/** Admin sets a temporary password (also unlocks the account and signs that user out). */
export const POST = guarded("users.manage", async (req, me, ctx: RouteContext<"/api/users/[id]/password">) => ({
  user: await resetPassword(me, idParam((await ctx.params).id), await body(req, PasswordReset)),
}));
