import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Actor } from "@/modules/identity";
import { ApiError, type Executor, getDb, optionalText } from "@/modules/platform";
import { todayIST, isDay } from "@/modules/platform/client";
import { CHART } from "./chart-of-accounts";
import { organizations } from "@/modules/platform/schema";
import { accounts, periodLocks, voucherLines } from "./schema";
import type { AccountDTO } from "./types";

/** Chart of accounts (per entity) and the period lock. */

/** Seed the default chart for an entity; accounts added in later releases appear for old entities. */
export async function ensureChart(db: Executor, orgId: number): Promise<void> {
  // temples keep the temple wording; other businesses get plain names (only when an account is first added)
  const [org] = await db.select({ orgType: organizations.orgType }).from(organizations).where(eq(organizations.id, orgId));
  const temple = (org?.orgType ?? "temple") === "temple";
  await db
    .insert(accounts)
    .values(
      CHART.filter((c) => !temple || !c.businessOnly).map((c) => {
        const words = !temple && c.business ? c.business : c;
        return { orgId, code: c.code, name: words.name, nameLocal: words.nameLocal, type: c.type, groupName: c.group, isCash: !!c.isCash, systemKey: c.key ?? null };
      }),
    )
    .onConflictDoNothing();
}


export async function listAccounts(orgId: number): Promise<AccountDTO[]> {
  const db = await getDb();
  return (await db.select().from(accounts).where(eq(accounts.orgId, orgId)).orderBy(asc(accounts.code))).map((x) => ({
    id: x.id, code: x.code, name: x.name, nameLocal: x.nameLocal, type: x.type, group: x.groupName, isCash: x.isCash, systemKey: x.systemKey, active: x.active, updatedBy: x.updatedBy, updatedAt: x.updatedAt.toISOString(),
  }));
}

export const AccountInput = z.object({
  code: z.string().trim().regex(/^\d{4,6}$/, "4–6 digits, e.g. 5205"),
  name: z.string().trim().min(1).max(120),
  nameLocal: optionalText(120),
  type: z.enum(["asset", "liability", "fund", "income", "expense"]),
  group: z.string().trim().min(1).max(60),
  isCash: z.boolean().default(false),
  active: z.boolean().default(true),
});

export async function saveAccount(me: Actor, id: number | null, input: z.infer<typeof AccountInput>): Promise<void> {
  const db = await getDb();
  if (input.isCash && input.type !== "asset") throw new ApiError(422, "cash_asset", "Cash / bank accounts are assets");
  try {
    if (!id) {
      await db.insert(accounts).values({ orgId: me.orgId, code: input.code, name: input.name, nameLocal: input.nameLocal, type: input.type, groupName: input.group, isCash: input.isCash, active: input.active, createdBy: me.username, updatedBy: me.username });
      return;
    }
    const [cur] = await db.select().from(accounts).where(and(eq(accounts.id, id), eq(accounts.orgId, me.orgId)));
    if (!cur) throw new ApiError(404, "not_found", "Account not found");
    const used = (await db.select({ n: sql<number>`count(*)` }).from(voucherLines).where(eq(voucherLines.accountId, id)))[0].n > 0;
    // type of a used / system account is fixed (statements depend on it)
    if ((used || cur.systemKey) && input.type !== cur.type) throw new ApiError(409, "in_use", "This account already has entries — its type can't change");
    if (cur.systemKey && !input.active) throw new ApiError(409, "system", "This account is used by automatic entries and can't be switched off");
    await db.update(accounts).set({ code: input.code, name: input.name, nameLocal: input.nameLocal, type: input.type, groupName: input.group, isCash: input.isCash, active: input.active, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(accounts.id, id));
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (/accounts_org_code_uq/.test(String((e as { cause?: { message?: string } })?.cause?.message ?? e))) throw new ApiError(409, "duplicate", "Another account has this code");
    throw e;
  }
}

export async function setLock(me: Actor, upTo: string | null): Promise<void> {
  const db = await getDb();
  if (upTo === null) {
    await db.delete(periodLocks).where(eq(periodLocks.orgId, me.orgId));
    return;
  }
  if (!isDay(upTo) || upTo >= todayIST()) throw new ApiError(422, "bad_date", "Lock up to a date before today");
  await db
    .insert(periodLocks)
    .values({ orgId: me.orgId, lockedUpTo: upTo, lockedBy: me.username })
    .onConflictDoUpdate({ target: periodLocks.orgId, set: { lockedUpTo: upTo, lockedBy: me.username, lockedAt: sql`now()` } });
}
