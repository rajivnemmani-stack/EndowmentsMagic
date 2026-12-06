import { idParam } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { withdraw } from "@/modules/approvals";

/** POST — the maker takes back a request that is still waiting. */
export const POST = guarded(null, async (_req, me, ctx: RouteContext<"/api/approvals/[id]/withdraw">) => ({ request: await withdraw(me, idParam((await ctx.params).id)) }));
