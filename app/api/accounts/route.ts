import { connection } from "next/server";
import { NO_PARAMS, body, getDb } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { AccountInput, balancesByCode, listAccounts, lockedUpTo } from "@/modules/finance";
import { todayIST } from "@/modules/platform/client";
import { listSuppliers } from "@/modules/parties";
import { CONTROLLED, controlled } from "../_approvals";

/** GET — chart of accounts with balances, period lock, vendors. */
const load = guarded("accounts.view", async (_req, me) => {
  const db = await getDb();
  const [bal, accounts, locked, vendors] = await Promise.all([balancesByCode([me.orgId], null, todayIST()), listAccounts(me.orgId), lockedUpTo(db, me.orgId), listSuppliers(me.orgId)]);
  const balances = Object.fromEntries([...bal].map(([code, m]) => [code, m.get(me.orgId) ?? 0]));
  return { accounts, balances, lockedUpTo: locked, vendors };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — add an account. */
export const POST = guarded("accounts.close", async (req, me) => controlled(req, me, CONTROLLED.accountCreate, await body(req, AccountInput)));
