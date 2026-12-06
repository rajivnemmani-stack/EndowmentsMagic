import { connection } from "next/server";
import { z } from "zod";
import { ApiError, body, getDb, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { listResellerSales, recordResellerSale, ResellerSaleInput } from "@/modules/billing";

const Filter = z.object({ resellerId: z.coerce.number().int().positive().optional() });

/** GET ?resellerId — what resellers sold to their own buyers (who, where, what, at what price). */
const load = guarded("billing.view", async (req, me) => {
  const f = Filter.safeParse({ resellerId: new URL(req.url).searchParams.get("resellerId") || undefined });
  if (!f.success) throw new ApiError(400, "invalid", "Bad filter");
  return { sales: await listResellerSales(me.orgId, f.data) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — record a reseller's sale by hand. */
export const POST = guarded("billing.edit", async (req, me) => recordResellerSale(await getDb(), me.orgId, me.username, await body(req, ResellerSaleInput)));
