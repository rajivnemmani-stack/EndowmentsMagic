import { connection } from "next/server";
import { NO_PARAMS, body, guarded } from "@/lib/api";
import { OrgInput, updateOrg } from "@/lib/masters";
import { currentOrg } from "@/lib/repo";

const load = guarded(null, async () => ({ org: await currentOrg() }));

export async function GET(req: Request) {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load(req, NO_PARAMS);
}

export const PUT = guarded("settings.edit", async (req) => ({ org: await updateOrg(await body(req, OrgInput)) }));
