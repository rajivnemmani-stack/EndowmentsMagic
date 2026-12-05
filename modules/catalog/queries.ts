import "server-only";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { ApiError, type Executor, getDb } from "@/modules/platform";
import { items, units } from "./schema";
import { todayIST } from "@/modules/platform/client";
import type { ItemType, ItemDTO, UnitDTO } from "./types";

/**
 * Items with their unit, in display order. Defaults to finished goods (what projections are about);
 * `type: "all"` for the master screens. `alsoIds` = include these even if inactive.
 */
export async function listItems(
  orgId: number,
  opts: { includeInactive?: boolean; alsoIds?: number[]; type?: ItemType | "all" } = {},
): Promise<ItemDTO[]> {
  const type = opts.type ?? "finished_good";
  const db = await getDb();
  const rows = await db
    .select({
      item: items,
      unit: units,
      // selling price in effect today (price master: latest revision on or before today)
      price: sql<string | null>`(select p.price from item_prices p where p.item_id = ${items.id} and p.effective_from <= ${todayIST()} order by p.effective_from desc limit 1)`,
    })
    .from(items)
    .innerJoin(units, eq(units.id, items.unitId))
    .where(
      and(
        eq(items.orgId, orgId),
        type === "all" ? undefined : eq(items.itemType, type),
        opts.includeInactive
          ? undefined
          : opts.alsoIds?.length
            ? or(eq(items.active, true), inArray(items.id, opts.alsoIds))
            : eq(items.active, true),
      ),
    )
    .orderBy(asc(items.sortOrder), asc(items.id));
  return rows.map(({ item, unit, price }) => ({
    id: item.id,
    itemType: item.itemType,
    code: item.code,
    name: item.name,
    nameLocal: item.nameLocal,
    categoryId: item.categoryId,
    unitId: unit.id,
    unit: unit.code,
    allowDecimal: unit.allowDecimal,
    active: item.active,
    sortOrder: item.sortOrder,
    shelfLifeDays: item.shelfLifeDays,
    storageId: item.storageId,
    salePrice: price === null ? null : Number(price),
    purchasePrice: item.purchasePrice === null ? null : Number(item.purchasePrice),
    preferredSupplierId: item.preferredSupplierId,
    updatedBy: item.updatedBy,
    updatedAt: item.updatedAt.toISOString(),
  }));
}

export async function activeItems(orgId: number): Promise<ItemDTO[]> {
  return listItems(orgId);
}

export async function listUnits(orgId: number): Promise<UnitDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(units).where(eq(units.orgId, orgId)).orderBy(asc(units.id));
  return rows.map((u) => ({ id: u.id, code: u.code, name: u.name, nameLocal: u.nameLocal, allowDecimal: u.allowDecimal, active: u.active, updatedBy: u.updatedBy, updatedAt: u.updatedAt.toISOString() }));
}

/** One item of the entity (any type, active or not); 404 if it isn't theirs. */
export async function getItem(db: Executor, orgId: number, itemId: number) {
  const [it] = await db.select().from(items).where(and(eq(items.id, itemId), eq(items.orgId, orgId)));
  if (!it) throw new ApiError(404, "not_found", "Item not found");
  return it;
}

/** Names of items by id (for messages). */
export async function itemNames(db: Executor, orgId: number, ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ id: items.id, name: items.name }).from(items).where(and(eq(items.orgId, orgId), inArray(items.id, ids)));
  return new Map(rows.map((r) => [r.id, r.name]));
}
