import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Executor } from "@/modules/platform";
import { bomLines, boms } from "./schema";
import { perUnit } from "./bom-math";

/** The active recipe of a product, as other modules need it (production, purchase planning, reports). */
interface Recipe {
  bomId: number;
  version: number;
  itemId: number;
  outputQty: number;
  lines: { componentId: number; qty: number; wastagePct: number }[];
}

export async function activeRecipes(db: Executor, orgId: number, itemIds: number[]): Promise<Map<number, Recipe>> {
  const out = new Map<number, Recipe>();
  if (!itemIds.length) return out;
  const rows = await db
    .select({ bom: boms, line: bomLines })
    .from(boms)
    .innerJoin(bomLines, eq(bomLines.bomId, boms.id))
    .where(and(eq(boms.orgId, orgId), eq(boms.status, "active"), inArray(boms.itemId, itemIds)))
    .orderBy(asc(bomLines.position));
  for (const { bom, line } of rows) {
    const r = out.get(bom.itemId) ?? { bomId: bom.id, version: bom.version, itemId: bom.itemId, outputQty: Number(bom.outputQty), lines: [] };
    r.lines.push({ componentId: line.componentId, qty: Number(line.qty), wastagePct: Number(line.wastagePct) });
    out.set(bom.itemId, r);
  }
  return out;
}

/** Materials needed for product quantities (through each product's recipe), and what each is used for. */
export function materialsFor(recipes: Map<number, Recipe>, productQty: Map<number, number>) {
  const need = new Map<number, { required: number; usedFor: Map<number, number> }>();
  for (const [itemId, qty] of productQty) {
    const r = recipes.get(itemId);
    if (!r) continue;
    for (const l of r.lines) {
      const q = perUnit(l, r.outputQty) * qty;
      const n = need.get(l.componentId) ?? { required: 0, usedFor: new Map<number, number>() };
      n.required += q;
      n.usedFor.set(itemId, (n.usedFor.get(itemId) ?? 0) + q);
      need.set(l.componentId, n);
    }
  }
  return need;
}
