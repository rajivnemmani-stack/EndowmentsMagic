import { connection } from "next/server";
import { z } from "zod";
import { ApiError, day, getDb, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ratesForClient } from "@/modules/billing";

const Q = z.object({ clientId: z.coerce.number().int().positive(), date: day });

/** GET ?clientId&date — the rates this customer pays on that day (their group's price, else the standard price). */
const load = guarded("billing.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const q = Q.safeParse({ clientId: sp.get("clientId"), date: sp.get("date") });
  if (!q.success) throw new ApiError(400, "invalid", "clientId and date are needed");
  return { rates: await ratesForClient(await getDb(), me.orgId, q.data.clientId, q.data.date) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
