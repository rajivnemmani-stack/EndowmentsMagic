import "server-only";
import type { Executor } from "@/modules/platform";
import { suppliers } from "./schema";

/** Bulk-add vendors (demo / onboarding); returns name → id of those added. */
export async function seedSuppliers(
  db: Executor,
  orgId: number,
  list: { name: string; contactPerson?: string | null; phone?: string | null; address?: string | null }[],
): Promise<Map<string, number>> {
  if (!list.length) return new Map();
  const rows = await db
    .insert(suppliers)
    .values(list.map((v) => ({ orgId, name: v.name, contactPerson: v.contactPerson ?? null, phone: v.phone ?? null, address: v.address ?? null })))
    .onConflictDoNothing()
    .returning({ id: suppliers.id, name: suppliers.name });
  return new Map(rows.map((r) => [r.name, r.id]));
}
