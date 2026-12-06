import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, type Executor, type Tx } from "./db";
import { ApiError } from "./errors";
import { idempotencyKeys } from "./schema";

/** Who sent the request (a signed-in user, in an entity). */
interface Caller {
  id: number;
  orgId: number;
}

/** The key the browser sends with every user action (see platform/ui/net.ts). */
export function idempotencyKey(req: Request): string | null {
  const k = req.headers.get("idempotency-key");
  if (!k) return null;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(k)) throw new ApiError(400, "bad_key", "Bad Idempotency-Key");
  return k;
}

async function stored(db: Executor, me: Caller, key: string, action: string) {
  const [prev] = await db.select().from(idempotencyKeys).where(and(eq(idempotencyKeys.orgId, me.orgId), eq(idempotencyKeys.key, key)));
  if (!prev) return null;
  if (prev.action !== action || prev.userId !== me.id) throw new ApiError(422, "key_reused", "This request key was already used for something else");
  return prev;
}

/**
 * Strict: the change and its key commit together (or not at all). A retry after a crash either
 * finds the key (→ same answer, no second change) or finds nothing (→ the first attempt never
 * happened, so doing it now is correct). Use for additive changes (stock movements).
 */
export async function atomicOnce<T>(me: Caller, key: string | null, action: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    if (!key) return fn(tx);
    const [row] = await tx
      .insert(idempotencyKeys)
      .values({ orgId: me.orgId, key, userId: me.id, action })
      .onConflictDoNothing()
      .returning();
    if (!row) return (await stored(tx, me, key, action))!.response as T; // already done → replay
    const result = await fn(tx);
    // an action that returns nothing is stored as null (undefined would leave nothing to set)
    await tx.update(idempotencyKeys).set({ response: (result ?? null) as object }).where(eq(idempotencyKeys.id, row.id));
    return result;
  });
}

/**
 * Light: replay a finished result if we have one, otherwise run and remember it. For creates that
 * are already protected by unique constraints (items, units, users…), where the rare
 * crash-between-commit-and-record case just yields a clear "already exists" instead of a duplicate.
 */
export async function replayable<T>(me: Caller, key: string | null, action: string, fn: () => Promise<T>): Promise<T> {
  if (!key) return fn();
  const db = await getDb();
  const prev = await stored(db, me, key, action);
  if (prev) return prev.response as T;
  const result = await fn();
  await db.insert(idempotencyKeys).values({ orgId: me.orgId, key, userId: me.id, action, response: result as object }).onConflictDoNothing();
  return result;
}
