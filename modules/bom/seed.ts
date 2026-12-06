import "server-only";
import { itemFacts } from "@/modules/catalog";
import type { Executor } from "@/modules/platform";
import { bomLines, boms } from "./schema";

interface RecipeSeed {
  product: string;
  outputQty: number;
  lines: { component: string; qty: number; wastagePct?: number }[];
}

/** Active recipes by product / material name (demo / onboarding). */
export async function seedRecipes(db: Executor, orgId: number, recipes: RecipeSeed[]): Promise<void> {
  const all = await itemFacts(db, orgId);
  const find = (name: string, product: boolean) => all.find((i) => i.name === name && (i.type === "finished_good") === product);
  for (const r of recipes) {
    const product = find(r.product, true);
    if (!product) continue;
    const [bom] = await db
      .insert(boms)
      .values({ orgId, itemId: product.id, version: 1, status: "active", outputQty: String(r.outputQty), createdBy: "system", activatedBy: "system", activatedAt: new Date() })
      .onConflictDoNothing()
      .returning();
    if (!bom) continue;
    const lines = r.lines.map((l, position) => ({ l, position, c: find(l.component, false) })).filter((x) => x.c);
    if (lines.length)
      await db.insert(bomLines).values(lines.map(({ l, position, c }) => ({ bomId: bom.id, componentId: c!.id, qty: String(l.qty), wastagePct: String(l.wastagePct ?? 0), position })));
  }
}
