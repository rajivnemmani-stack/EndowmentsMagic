import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { listDues } from "@/modules/payments";

/** GET — every due, both ways, for the payments dashboard. */
const load = guarded("payments.view", async (_req, me) => {
  const [receive, pay] = await Promise.all([listDues(me.orgId, "receive"), listDues(me.orgId, "pay")]);
  return { dues: [...receive, ...pay] };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
