import { connection } from "next/server";
import { z } from "zod";
import { ApiError, atomicOnce, body, idempotencyKey, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { listAccounts } from "@/modules/finance";
import { listClients, listSuppliers } from "@/modules/parties";
import { createDue, DueInput, listDues } from "@/modules/payments";

const Direction = z.enum(["pay", "receive"]);

/** GET ?direction=pay|receive — dues with their payments, plus the parties and accounts the forms need. */
const load = guarded("payments.view", async (req, me) => {
  const d = Direction.safeParse(new URL(req.url).searchParams.get("direction"));
  if (!d.success) throw new ApiError(400, "invalid", "direction must be pay or receive");
  const [dues, parties, accounts] = await Promise.all([
    listDues(me.orgId, d.data),
    d.data === "pay" ? listSuppliers(me.orgId) : listClients(me.orgId),
    listAccounts(me.orgId),
  ]);
  return {
    dues,
    parties: parties.map((p) => ({ id: p.id, name: p.name, phone: p.phone, active: p.active, creditDays: "creditDays" in p ? p.creditDays : 30 })),
    cashAccounts: accounts.filter((a) => a.isCash && a.active).map((a) => ({ id: a.id, name: a.name })),
    forAccounts: accounts
      .filter((a) => a.active && !a.isCash && (d.data === "pay" ? ["expense", "asset"].includes(a.type) : a.type === "income") && !["creditors", "debtors"].includes(a.systemKey ?? ""))
      .map((a) => ({ id: a.id, name: `${a.code} ${a.name}` })),
  };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — record a bill to pay / to receive (a new transaction: no approval needed). */
export const POST = guarded("payments.edit", async (req, me) => {
  const input = await body(req, DueInput);
  return atomicOnce(me, idempotencyKey(req), "payments.due", (tx) => createDue(tx, me, input));
});
