import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { AccountInput } from "@/modules/finance";
import { CONTROLLED, controlled } from "../../_approvals";

export const PUT = guarded("accounts.close", async (req, me, ctx: RouteContext<"/api/accounts/[id]">) =>
  controlled(req, me, CONTROLLED.accountUpdate, { id: idParam((await ctx.params).id), input: await body(req, AccountInput) }),
);
