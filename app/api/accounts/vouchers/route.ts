import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { listVouchers } from "@/modules/finance";
import { isDay, todayIST } from "@/modules/platform/client";

/** GET ?from&to[&accountId] — day book. */
const load = guarded("accounts.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const to = isDay(sp.get("to") ?? "") ? sp.get("to")! : todayIST();
  const from = isDay(sp.get("from") ?? "") ? sp.get("from")! : to;
  return { vouchers: await listVouchers(me.orgId, { from, to, accountId: Number(sp.get("accountId")) || undefined }) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
