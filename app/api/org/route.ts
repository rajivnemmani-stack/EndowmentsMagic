import { connection } from "next/server";
import { body, handle } from "@/lib/api";
import { OrgInput, updateOrg } from "@/lib/masters";
import { currentOrg } from "@/lib/repo";

const load = handle(async () => ({ org: await currentOrg() }));

export async function GET() {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load();
}

export const PUT = handle(async (req: Request) => ({ org: await updateOrg(await body(req, OrgInput)) }));
