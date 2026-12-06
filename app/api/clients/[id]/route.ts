import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ClientInput } from "@/modules/parties";
import { CONTROLLED, controlled } from "../../_approvals";

export const PUT = guarded("payments.edit", async (req, me, ctx: RouteContext<"/api/clients/[id]">) =>
  controlled(req, me, CONTROLLED.clientUpdate, { id: idParam((await ctx.params).id), input: await body(req, ClientInput) }),
);
