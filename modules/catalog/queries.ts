import "server-only";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { ApiError, type Executor, getDb, type Tx } from "@/modules/platform";
import { items, units } from "./schema";
import type { ItemType, ItemDTO, UnitDTO } from "./types";
import type { SizeUnit } from "./size";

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
  return rows.map(({ item, unit }) => ({
    id: item.id,
    itemType: item.itemType,
    code: item.code,
    name: item.name,
    nameLocal: item.nameLocal,
    baseName: item.baseName ?? item.name,
    size: item.size === null ? null : Number(item.size),
    sizeUnit: item.sizeUnit as SizeUnit | null,
    categoryId: item.categoryId,
    unitId: unit.id,
    unit: unit.code,
    allowDecimal: unit.allowDecimal,
    active: item.active,
    sortOrder: item.sortOrder,
    shelfLifeDays: item.shelfLifeDays,
    storageId: item.storageId,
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

/** What other modules need to know about items (read model): never their table. */
export interface ItemFact {
  id: number;
  name: string;
  type: ItemType;
  unit: string;
  allowDecimal: boolean;
  active: boolean;
  sortOrder: number;
  purchasePrice: number | null;
  preferredSupplierId: number | null;
  shelfLifeDays: number | null;
}

/** Items of the entity by any mix of ids, type and names (all optional, combined with AND). */
export async function itemFacts(db: Executor, orgId: number, f: { ids?: number[]; type?: ItemType; names?: string[] } = {}): Promise<ItemFact[]> {
  if (f.ids?.length === 0 || f.names?.length === 0) return [];
  const rows = await db
    .select({ i: items, unit: units.code, allowDecimal: units.allowDecimal })
    .from(items)
    .innerJoin(units, eq(units.id, items.unitId))
    .where(and(eq(items.orgId, orgId), f.ids ? inArray(items.id, f.ids) : undefined, f.type ? eq(items.itemType, f.type) : undefined, f.names ? inArray(items.name, f.names) : undefined))
    .orderBy(asc(items.sortOrder), asc(items.id));
  return rows.map(({ i, unit, allowDecimal }) => ({
    id: i.id,
    name: i.name,
    type: i.itemType,
    unit,
    allowDecimal,
    active: i.active,
    sortOrder: i.sortOrder,
    purchasePrice: i.purchasePrice === null ? null : Number(i.purchasePrice),
    preferredSupplierId: i.preferredSupplierId,
    shelfLifeDays: i.shelfLifeDays,
  }));
}

/**
 * Row-lock items for the rest of the transaction, so stock moves of the same items queue up
 * instead of racing (used by inventory before FEFO allocation).
 */
export async function lockItems(tx: Tx, ids: number[]): Promise<void> {
  if (ids.length) await tx.select({ id: items.id }).from(items).where(inArray(items.id, ids)).for("update");
}
