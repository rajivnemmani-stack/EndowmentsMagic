import { body, idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ClientGroupInput, saveClientGroup } from "@/modules/parties";

export const PUT = guarded("billing.edit", async (req, me, ctx: RouteContext<"/api/customer-groups/[id]">) => ({ group: await saveClientGroup(me, idParam((await ctx.params).id), await body(req, ClientGroupInput)) }));
