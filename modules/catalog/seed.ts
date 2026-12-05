import "server-only";
import { and, eq } from "drizzle-orm";
import type { Executor } from "@/modules/platform";
import type { OrgType } from "@/modules/platform/client";
import { ORG_PRESETS } from "./presets";
import { itemCategories, items, storageLocations, units } from "./schema";
import type { ItemType } from "./types";

/** A new entity's starter units, categories and storage places (its business type's preset). Idempotent. */
export async function seedCatalogPreset(db: Executor, orgId: number, orgType: OrgType): Promise<void> {
  const p = ORG_PRESETS[orgType];
  await db.insert(units).values(p.units.map((u) => ({ ...u, nameLocal: u.nameLocal ?? null, orgId }))).onConflictDoNothing();
  await db.insert(storageLocations).values(p.storages.map((s) => ({ ...s, nameLocal: s.nameLocal ?? null, orgId }))).onConflictDoNothing();
  const cats: [ItemType, string[]][] = [["finished_good", p.categories], ["raw_material", p.rawCategories], ["packing_material", p.packingCategories]];
  for (const [itemType, names] of cats) {
    const [any] = await db.select({ id: itemCategories.id }).from(itemCategories).where(and(eq(itemCategories.orgId, orgId), eq(itemCategories.itemType, itemType))).limit(1);
    if (!any) await db.insert(itemCategories).values(names.map((name, i) => ({ orgId, itemType, name, sortOrder: i })));
  }
}

export interface ItemSeed {
  name: string;
  nameLocal: string;
  unit: string;
  category: string;
  shelfLifeDays: number | null;
  storage?: string;
}

/** Bulk-add items (demo / onboarding). Units, categories and storage places are matched by code / name. */
export async function seedItems(db: Executor, orgId: number, itemType: ItemType, seeds: ItemSeed[]): Promise<void> {
  if (!seeds.length) return;
  const [unitRows, catRows, storeRows] = await Promise.all([
    db.select().from(units).where(eq(units.orgId, orgId)),
    db.select().from(itemCategories).where(and(eq(itemCategories.orgId, orgId), eq(itemCategories.itemType, itemType))),
    db.select().from(storageLocations).where(eq(storageLocations.orgId, orgId)),
  ]);
  await db
    .insert(items)
    .values(
      seeds.map((it, i) => ({
        orgId,
        itemType,
        name: it.name,
        nameLocal: it.nameLocal,
        unitId: unitRows.find((u) => u.code === it.unit)!.id,
        categoryId: catRows.find((c) => c.name === it.category)?.id ?? null,
        shelfLifeDays: it.shelfLifeDays,
        storageId: storeRows.find((s) => s.code === it.storage)?.id ?? null,
        sortOrder: i,
      })),
    )
    .onConflictDoNothing();
}

/** Set an item's usual vendor and purchase price (by item name). */
export async function setUsualVendor(db: Executor, orgId: number, itemName: string, supplierId: number, price: number): Promise<void> {
  await db.update(items).set({ preferredSupplierId: supplierId, purchasePrice: String(price) }).where(and(eq(items.orgId, orgId), eq(items.name, itemName)));
}
