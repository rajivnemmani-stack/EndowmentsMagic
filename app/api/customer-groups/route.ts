import { connection } from "next/server";
import { ApiError, body, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ClientGroupInput, listClientGroups, saveClientGroup } from "@/modules/parties";

/** GET — customer groups (an area or kind of buyer, with its own prices). */
const load = guarded(null, async (_req, me) => {
  if (!["billing.view", "masters.view", "payments.view"].some((p) => me.permissions.has(p as never))) throw new ApiError(403, "forbidden", "Your role does not allow this");
  return { groups: await listClientGroups(me.orgId) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

export const POST = guarded("billing.edit", async (req, me) => ({ group: await saveClientGroup(me, null, await body(req, ClientGroupInput)) }));
