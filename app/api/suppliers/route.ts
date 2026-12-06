import { connection } from "next/server";
import { ApiError, body, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { SupplierInput, listSuppliers } from "@/modules/parties";
import { CONTROLLED, controlled } from "../_approvals";

const load = guarded(null, async (_req, me) => {
  if (!["purchases.view", "masters.view"].some((p) => me.permissions.has(p as never))) throw new ApiError(403, "forbidden", "Your role does not allow this");
  return { suppliers: await listSuppliers(me.orgId) };
});

/** GET /api/suppliers — the vendor master. */
export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

export const POST = guarded("purchases.edit", async (req, me) => controlled(req, me, CONTROLLED.vendorCreate, await body(req, SupplierInput)));
