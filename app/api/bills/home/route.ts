import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { todayIST } from "@/modules/platform/client";
import { guarded } from "@/modules/identity";
import { tradeHome } from "@/modules/billing";

/** GET — the owner's home: today and this month, products running out, who owes most. */
const load = guarded("billing.view", async (_req, me) => tradeHome(me, todayIST()));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
