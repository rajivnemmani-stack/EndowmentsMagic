import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { GRAINS, dashboard, type Grain } from "@/modules/insights";
import { isDay, todayIST } from "@/modules/platform/client";

/** GET /api/dashboard?grain=day|week|month|year&date=YYYY-MM-DD[&entity=id] — EO metrics across entities. */
const load = guarded(null, async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const g = sp.get("grain") as Grain;
  const d = sp.get("date") ?? "";
  return dashboard(me, GRAINS.includes(g) ? g : "month", isDay(d) ? d : todayIST(), Number(sp.get("entity")) || undefined);
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
