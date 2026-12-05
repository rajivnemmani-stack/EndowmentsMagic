import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { AccountInput, saveAccount } from "@/modules/finance";

export const PUT = guarded("accounts.close", async (req, me, ctx: RouteContext<"/api/accounts/[id]">) => {
  await saveAccount(me, idParam((await ctx.params).id), await body(req, AccountInput));
});
