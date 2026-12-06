import { connection } from "next/server";
import { ApiError, body, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ClientInput, listClients } from "@/modules/parties";
import { CONTROLLED, controlled } from "../_approvals";

/** GET /api/clients — the client master. */
const load = guarded(null, async (_req, me) => {
  if (!["payments.view", "masters.view"].some((p) => me.permissions.has(p as never))) throw new ApiError(403, "forbidden", "Your role does not allow this");
  return { clients: await listClients(me.orgId) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

export const POST = guarded("payments.edit", async (req, me) => controlled(req, me, CONTROLLED.clientCreate, await body(req, ClientInput)));
