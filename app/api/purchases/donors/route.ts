import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { listDonors } from "@/modules/procurement";

/** GET — past donors for type-ahead on the material receipt form. */
const load = guarded("purchases.receive", async (_req, me) => ({ donors: await listDonors(me) }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
