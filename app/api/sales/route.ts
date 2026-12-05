import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { addDays, isDay, todayIST } from "@/modules/platform/client";
import { pricesOn } from "@/modules/pricing";
import { dayParam, getDay, listDays } from "@/modules/sales";

/** GET /api/sales?date=YYYY-MM-DD → that day's sheet, prices in force that day, and the last 45 days' totals. */
const load = guarded("sales.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const date = dayParam(sp.get("date") ?? todayIST());
  const to = sp.get("to") && isDay(sp.get("to")!) ? sp.get("to")! : todayIST();
  const from = sp.get("from") && isDay(sp.get("from")!) ? sp.get("from")! : addDays(to, -44);
  return { day: await getDay(me, date), days: await listDays(me, from, to), prices: await pricesOn(me.orgId, date) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
