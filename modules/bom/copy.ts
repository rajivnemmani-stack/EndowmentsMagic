import "server-only";
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/modules/platform";
import { bomLines, boms } from "./schema";

/** Copy active recipes (as version 1) to a new entity. */
export async function copyRecipes(tx: Tx, fromOrg: number, toOrg: number, by: string, itemMap: Map<number, number>): Promise<void> {
  for (const b of await tx.select().from(boms).where(and(eq(boms.orgId, fromOrg), eq(boms.status, "active")))) {
    const [nb] = await tx
      .insert(boms)
      .values({ orgId: toOrg, itemId: itemMap.get(b.itemId)!, version: 1, status: "active", outputQty: b.outputQty, notes: b.notes, createdBy: by, updatedBy: by, activatedBy: by, activatedAt: new Date() })
      .returning();
    const lines = await tx.select().from(bomLines).where(eq(bomLines.bomId, b.id));
    if (lines.length)
      await tx.insert(bomLines).values(lines.map((l) => ({ bomId: nb.id, componentId: itemMap.get(l.componentId)!, qty: l.qty, wastagePct: l.wastagePct, position: l.position, notes: l.notes })));
  }
}
