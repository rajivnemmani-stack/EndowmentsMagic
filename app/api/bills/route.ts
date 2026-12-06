import { connection } from "next/server";
import { z } from "zod";
import { ApiError, atomicOnce, body, day, idempotencyKey, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { BillInput, createBill, listBills } from "@/modules/billing";

const Filter = z.object({ clientId: z.coerce.number().int().positive().optional(), from: day.optional(), to: day.optional() });

/** GET ?clientId&from&to — customer bills, newest first, with what is still owed on each. */
const load = guarded("billing.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const f = Filter.safeParse({ clientId: sp.get("clientId") || undefined, from: sp.get("from") || undefined, to: sp.get("to") || undefined });
  if (!f.success) throw new ApiError(400, "invalid", "Bad filter");
  return { bills: await listBills(me.orgId, f.data) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — a new bill: stock out, sale in the books, and a due with the customer's credit days. */
export const POST = guarded("billing.edit", async (req, me) => {
  const input = await body(req, BillInput);
  return atomicOnce(me, idempotencyKey(req), "billing.bill", (tx) => createBill(tx, me, input, "app"));
});
