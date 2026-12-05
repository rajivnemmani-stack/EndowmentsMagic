import { connection } from "next/server";
import { body, getOrg, NO_PARAMS, OrgInput, updateOrg } from "@/modules/platform";
import { guarded } from "@/modules/identity";

const load = guarded(null, async (_req, me) => ({ org: await getOrg(me.orgId) }));

export async function GET(req: Request) {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load(req, NO_PARAMS);
}

export const PUT = guarded("settings.edit", async (req, me) => ({ org: await updateOrg(me, await body(req, OrgInput)) }));
