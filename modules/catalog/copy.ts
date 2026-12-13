import "server-only";
import { asc, eq } from "drizzle-orm";
import type { Tx } from "@/modules/platform";
import { itemCategories, items, storageLocations, units } from "./schema";

/**
 * Copy the catalog to a new entity: units / storages by code and categories by (type, name) reuse
 * the new entity's presets; items are copied with their usual vendor mapped. Returns item id map.
 */
export async function copyCatalog(tx: Tx, fromOrg: number, toOrg: number, by: string, supMap: Map<number, number>): Promise<Map<number, number>> {
  const audit = { createdBy: by, updatedBy: by };
  // units / storages by code, categories by (type, name): reuse the new entity's presets, add the rest
  const unitMap = new Map<number, number>();
  const theirUnits = await tx.select().from(units).where(eq(units.orgId, toOrg));
  for (const u of await tx.select().from(units).where(eq(units.orgId, fromOrg))) {
    let t = theirUnits.find((x) => x.code === u.code);
    if (!t) [t] = await tx.insert(units).values({ orgId: toOrg, code: u.code, name: u.name, nameLocal: u.nameLocal, allowDecimal: u.allowDecimal, active: u.active, ...audit }).returning();
    unitMap.set(u.id, t.id);
  }
  const catMap = new Map<number, number>();
  const theirCats = await tx.select().from(itemCategories).where(eq(itemCategories.orgId, toOrg));
  for (const c of await tx.select().from(itemCategories).where(eq(itemCategories.orgId, fromOrg))) {
    let t = theirCats.find((x) => x.itemType === c.itemType && x.name === c.name);
    if (!t) [t] = await tx.insert(itemCategories).values({ orgId: toOrg, itemType: c.itemType, name: c.name, nameLocal: c.nameLocal, sortOrder: c.sortOrder, ...audit }).returning();
    catMap.set(c.id, t.id);
  }
  const storeMap = new Map<number, number>();
  const theirStores = await tx.select().from(storageLocations).where(eq(storageLocations.orgId, toOrg));
  for (const st of await tx.select().from(storageLocations).where(eq(storageLocations.orgId, fromOrg))) {
    let t = theirStores.find((x) => x.code === st.code);
    if (!t) [t] = await tx.insert(storageLocations).values({ orgId: toOrg, code: st.code, name: st.name, nameLocal: st.nameLocal, condition: st.condition, active: st.active, ...audit }).returning();
    storeMap.set(st.id, t.id);
  }
  const itemMap = new Map<number, number>();
  for (const it of await tx.select().from(items).where(eq(items.orgId, fromOrg)).orderBy(asc(items.sortOrder))) {
    const [t] = await tx
      .insert(items)
      .values({
        orgId: toOrg,
        itemType: it.itemType,
        code: it.code,
        name: it.name,
        nameLocal: it.nameLocal,
        baseName: it.baseName,
        size: it.size,
        sizeUnit: it.sizeUnit,
        categoryId: it.categoryId ? (catMap.get(it.categoryId) ?? null) : null,
        unitId: unitMap.get(it.unitId)!,
        active: it.active,
        sortOrder: it.sortOrder,
        shelfLifeDays: it.shelfLifeDays,
        storageId: it.storageId ? (storeMap.get(it.storageId) ?? null) : null,
        purchasePrice: it.purchasePrice,
        preferredSupplierId: it.preferredSupplierId ? (supMap.get(it.preferredSupplierId) ?? null) : null,
        ...audit,
      })
      .returning();
    itemMap.set(it.id, t.id);
  }
  return itemMap;
}
