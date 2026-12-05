import "server-only";
import { eq } from "drizzle-orm";
import type { Tx } from "@/modules/platform";
import { suppliers } from "./schema";

/** Copy vendors to a new entity; returns old id → new id. */
export async function copySuppliers(tx: Tx, fromOrg: number, toOrg: number, by: string): Promise<Map<number, number>> {
  const audit = { createdBy: by, updatedBy: by };
  const supMap = new Map<number, number>();
  for (const s of await tx.select().from(suppliers).where(eq(suppliers.orgId, fromOrg))) {
    const { id, orgId: _o, createdAt: _c, updatedAt: _u, createdBy: _cb, updatedBy: _ub, ...rest } = s; // eslint-disable-line @typescript-eslint/no-unused-vars
    const [t] = await tx.insert(suppliers).values({ ...rest, orgId: toOrg, ...audit }).returning();
    supMap.set(id, t.id);
  }
  return supMap;
}
