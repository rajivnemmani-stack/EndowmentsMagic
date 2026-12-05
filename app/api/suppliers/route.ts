import { connection } from "next/server";
import { ApiError, body, idempotencyKey, NO_PARAMS, replayable } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { SupplierInput, createSupplier, listSuppliers } from "@/modules/parties";

const load = guarded(null, async (_req, me) => {
  if (!["purchases.view", "masters.view"].some((p) => me.permissions.has(p as never))) throw new ApiError(403, "forbidden", "Your role does not allow this");
  return { suppliers: await listSuppliers(me.orgId) };
});

/** GET /api/suppliers — the vendor master. */
export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

export const POST = guarded("purchases.edit", async (req, me) => {
  const input = await body(req, SupplierInput);
  return replayable(me, idempotencyKey(req), "suppliers.create", async () => ({ supplier: await createSupplier(me, input) }));
});
