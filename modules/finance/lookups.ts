import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Executor } from "@/modules/platform";
import { accounts, vouchers } from "./schema";

/** What other modules need to know about accounts and entries (read model): never the tables. */
export interface AccountFact {
  id: number;
  code: string;
  name: string;
  type: "asset" | "liability" | "income" | "expense" | "fund";
  isCash: boolean;
  active: boolean;
  systemKey: string | null;
}

export async function accountFacts(db: Executor, orgId: number, ids: number[]): Promise<Map<number, AccountFact>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db
    .select({ id: accounts.id, code: accounts.code, name: accounts.name, type: accounts.type, isCash: accounts.isCash, active: accounts.active, systemKey: accounts.systemKey })
    .from(accounts)
    .where(and(eq(accounts.orgId, orgId), inArray(accounts.id, unique)));
  return new Map(rows.map((r) => [r.id, r]));
}

/** Entry numbers (e.g. "RV-2026-0019") by voucher id. */
export async function voucherNumbers(db: Executor, orgId: number, ids: number[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db.select({ id: vouchers.id, no: vouchers.voucherNo }).from(vouchers).where(and(eq(vouchers.orgId, orgId), inArray(vouchers.id, unique)));
  return new Map(rows.map((r) => [r.id, r.no]));
}
