import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, type Executor, getDb, getOrg, optionalText, requiredText, type Who } from "@/modules/platform";
import { usedItemIds, type FractionalQuantityCheck } from "./usage";
import { itemCategories, items, storageLocations, units } from "./schema";
import { listSuppliers, partyFact } from "@/modules/parties";
import { listItems, listUnits } from "./queries";
import type { CategoryDTO, ItemDTO, StorageDTO, UnitDTO } from "./types";
import { SIZE_UNITS, sizedName } from "./size";
import type { OrgDTO } from "@/modules/platform/client";
import type { SupplierDTO } from "@/modules/parties/client";

/**
 * Master data (items, units, categories, organization settings).
 * Rule of thumb for an ERP: anything referenced by transactions is deactivated, never deleted,
 * so past months keep pointing at real rows.
 */
const name = requiredText(120);
const optional = optionalText(120);

const itemType = z.enum(["finished_good", "raw_material", "packing_material"]);

export const ItemInput = z.object({
  itemType,
  name,
  nameLocal: optional,
  code: z
    .string()
    .trim()
    .max(32)
    .regex(/^[A-Za-z0-9._\-/]*$/, "Letters, digits and . _ - / only")
    .nullish()
    .transform((v) => (v ? v.toUpperCase() : null)),
  categoryId: z.number().int().positive().nullable(),
  unitId: z.number().int().positive(),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(100000).optional(),
  /** whole days, 0–3650 (0 = same day only); null = not tracked */
  shelfLifeDays: z.number().int("Whole days only").min(0).max(3650, "At most 3650 days (10 years)").nullable().default(null),
  storageId: z.number().int().positive().nullable().default(null),
  /** materials: usual purchase price per unit (₹) and supplier */
  purchasePrice: z.number().min(0).max(10_000_000).nullable().default(null),
  preferredSupplierId: z.number().int().positive().nullable().default(null),
  /** pack size of this item (500 ml); `name` is then the product ("Rose water") */
  size: z.number().min(0.001, "Size: more than 0").max(100_000).refine((n) => Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6, "Size: at most 3 decimals").nullable().default(null),
  sizeUnit: z.enum(SIZE_UNITS).nullable().default(null),
}).refine((i) => (i.size === null) === (i.sizeUnit === null), { message: "Size: enter how much and pick ml, L, g or kg", path: ["size"] });

const saysSize = (text: string, size: number | null) => size !== null && new RegExp(`(^|[^0-9.])${String(size).replace(".", "\\.")}([^0-9.]|$)`).test(text);

/** numeric columns are strings in the driver; a size is part of the name everything shows */
const toRow = (i: z.infer<typeof ItemInput>) => ({
  ...i,
  name: sizedName(i.name, i.size, i.sizeUnit),
  // a local name that already says its size ("రోజ్ వాటర్ 500 మి.లీ") keeps its own words
  nameLocal: i.nameLocal ? (saysSize(i.nameLocal, i.size) ? i.nameLocal.trim() : sizedName(i.nameLocal, i.size, i.sizeUnit)) : null,
  baseName: i.size === null ? null : i.name.trim(),
  size: i.size === null ? null : String(i.size),
  purchasePrice: i.purchasePrice === null ? null : String(i.purchasePrice),
});

export const StorageInput = z.object({
  code: z.string().trim().min(1).max(16).regex(/^[A-Za-z0-9._-]+$/, "Letters/digits only").transform((v) => v.toUpperCase()),
  name,
  nameLocal: optional,
  condition: z.string().trim().max(120).nullish().transform((v) => v || null),
  active: z.boolean().default(true),
});

export const UnitInput = z.object({
  code: z.string().trim().min(1).max(16).regex(/^[a-z0-9.]+$/i, "Letters/digits only").transform((v) => v.toLowerCase()),
  name,
  nameLocal: optional,
  allowDecimal: z.boolean(),
  active: z.boolean().default(true),
});

export const CategoryInput = z.object({ itemType, name, nameLocal: optional, sortOrder: z.number().int().min(0).optional() });

function unique(e: unknown, what: string): never {
  const msg = String((e as { cause?: { message?: string }; message?: string })?.cause?.message ?? (e as Error)?.message ?? e);
  if (/unique|duplicate/i.test(msg)) throw new ApiError(409, "duplicate", `${what} already exists`);
  throw e;
}

// ---------------- items ----------------
interface MastersBundle {
  org: OrgDTO;
  items: ItemDTO[];
  units: UnitDTO[];
  categories: CategoryDTO[];
  storages: StorageDTO[];
  suppliers: SupplierDTO[];
  /** ids of items referenced by any record — these can only be deactivated, never deleted */
  inUse: number[];
}

export async function itemsForAdmin(me: Who): Promise<MastersBundle> {
  const db = await getDb();
  const [org, list, unitList, categories, storages, supplierList, used] = await Promise.all([
    getOrg(me.orgId),
    listItems(me.orgId, { includeInactive: true, type: "all" }),
    listUnits(me.orgId),
    listCategories(me.orgId),
    listStorages(me.orgId),
    listSuppliers(me.orgId),
    usedItemIds(db, me.orgId),
  ]);
  return { org, items: list, units: unitList, categories, storages, suppliers: supplierList, inUse: [...used] };
}

async function assertRefs(orgId: number, unitId: number, categoryId: number | null, storageId: number | null = null, supplierId: number | null = null) {
  const db = await getDb();
  // independent checks: run them together
  const [u, c, st, sp] = await Promise.all([
    db.select({ id: units.id }).from(units).where(and(eq(units.id, unitId), eq(units.orgId, orgId))),
    categoryId ? db.select({ id: itemCategories.id }).from(itemCategories).where(and(eq(itemCategories.id, categoryId), eq(itemCategories.orgId, orgId))) : [true],
    storageId ? db.select({ id: storageLocations.id }).from(storageLocations).where(and(eq(storageLocations.id, storageId), eq(storageLocations.orgId, orgId))) : [true],
    supplierId ? partyFact(db, orgId, "supplier", supplierId) : true,
  ]);
  if (!u.length) throw new ApiError(422, "bad_unit", "Pick a unit");
  if (!c.length) throw new ApiError(422, "bad_category", "Unknown category");
  if (!sp) throw new ApiError(422, "bad_supplier", "Unknown supplier");
  if (!st.length) throw new ApiError(422, "bad_storage", "Unknown storage location");
}

export async function createItem(me: Who, input: z.infer<typeof ItemInput>): Promise<ItemDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  await assertRefs(org.id, input.unitId, input.categoryId, input.storageId, input.preferredSupplierId);
  const sortOrder =
    input.sortOrder ??
    ((
      await db
        .select({ m: sql<number>`coalesce(max(${items.sortOrder}), -1)` })
        .from(items)
        .where(and(eq(items.orgId, org.id), eq(items.itemType, input.itemType)))
    )[0].m + 1);
  try {
    const [row] = await db.insert(items).values({ ...toRow(input), sortOrder, orgId: org.id, createdBy: me.username, updatedBy: me.username }).returning();
    return (await listItems(org.id, { includeInactive: true, type: "all" })).find((i) => i.id === row.id)!;
  } catch (e) {
    unique(e, "An item with this name or code");
  }
}

export async function updateItem(me: Who, id: number, input: z.infer<typeof ItemInput>, fractional: FractionalQuantityCheck[]): Promise<ItemDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  await assertRefs(org.id, input.unitId, input.categoryId, input.storageId, input.preferredSupplierId);
  const [existing] = await db.select().from(items).where(and(eq(items.id, id), eq(items.orgId, org.id)));
  if (!existing) throw new ApiError(404, "not_found", "Item not found");
  if (existing.itemType !== input.itemType && (await usedItemIds(db, org.id, [id])).size)
    throw new ApiError(409, "in_use", "This item is already used in records; its type can't change");
  if (existing.unitId !== input.unitId) {
    // changing kg → pcs would make recorded 120.50 quantities invalid
    const [u] = await db.select().from(units).where(eq(units.id, input.unitId));
    if (!u.allowDecimal && (await anyFractional(db, org.id, [id], fractional)))
      throw new ApiError(409, "unit_in_use", "This item has decimal quantities recorded; pick a unit that allows decimals");
  }
  try {
    await db
      .update(items)
      .set({ ...toRow(input), sortOrder: input.sortOrder ?? existing.sortOrder, updatedBy: me.username, updatedAt: sql`now()` })
      .where(eq(items.id, id));
  } catch (e) {
    unique(e, "An item with this name or code");
  }
  return (await listItems(org.id, { includeInactive: true, type: "all" })).find((i) => i.id === id)!;
}

/** A product with all its sizes, saved together: every size or none (`id` null = a new size). */
export const ProductInput = z.object({
  sizes: z.array(z.object({ id: z.number().int().positive().nullable(), item: ItemInput })).min(1, "Add at least one size").max(30),
});

/**
 * Save a product's sizes in one go. Each size is its own item (own stock and price), so this is
 * the item create/update rules for each, then all the writes in one transaction: a clash on the
 * last size leaves the first ones as they were, and a retry starts clean.
 */
export async function saveProduct(me: Who, input: z.infer<typeof ProductInput>, fractional: FractionalQuantityCheck[]): Promise<ItemDTO[]> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  // reads and checks first, outside the transaction
  for (const s of input.sizes) {
    if (s.item.itemType !== "finished_good") throw new ApiError(422, "bad_type", "Only products come in sizes");
    await assertRefs(org.id, s.item.unitId, s.item.categoryId, s.item.storageId, s.item.preferredSupplierId);
  }
  const ids = input.sizes.flatMap((s) => (s.id === null ? [] : [s.id]));
  if (new Set(ids).size !== ids.length) throw new ApiError(422, "duplicate", "A size is there twice");
  const existing = ids.length ? await db.select().from(items).where(and(eq(items.orgId, org.id), inArray(items.id, ids))) : [];
  if (existing.length !== ids.length) throw new ApiError(404, "not_found", "Item not found");
  // a material is not a size of a product (its stock, recipes and purchases are a material's)
  if (existing.some((e) => e.itemType !== "finished_good")) throw new ApiError(409, "in_use", "Only products come in sizes");
  const rows = input.sizes.map((s) => ({ id: s.id, row: toRow(s.item), input: s.item }));
  const names = new Set<string>();
  for (const r of rows) {
    if (names.has(r.row.name)) throw new ApiError(422, "duplicate", `${r.row.name} is there twice`);
    names.add(r.row.name);
  }
  for (const r of rows) {
    const old = existing.find((e) => e.id === r.id);
    if (old && old.unitId !== r.input.unitId) {
      const [u] = await db.select().from(units).where(eq(units.id, r.input.unitId));
      if (!u.allowDecimal && (await anyFractional(db, org.id, [old.id], fractional)))
        throw new ApiError(409, "unit_in_use", `${old.name} has decimal quantities recorded; pick a unit that allows decimals`);
    }
  }
  let next =
    (
      await db
        .select({ m: sql<number>`coalesce(max(${items.sortOrder}), -1)` })
        .from(items)
        .where(and(eq(items.orgId, org.id), eq(items.itemType, "finished_good")))
    )[0].m + 1;
  const savedIds: number[] = [];
  try {
    await db.transaction(async (tx) => {
      // sizes may trade names and codes (200 ml → 500 ml while 500 ml → 1 L): free them first, as
      // names and codes are unique on every write, then write the new ones
      for (const e of existing)
        await tx.update(items).set({ name: `\u0001${e.id}`, code: null }).where(and(eq(items.id, e.id), eq(items.orgId, org.id)));
      for (const r of rows) {
        const old = existing.find((e) => e.id === r.id);
        if (old) {
          await tx
            .update(items)
            .set({ ...r.row, sortOrder: r.input.sortOrder ?? old.sortOrder, updatedBy: me.username, updatedAt: sql`now()` })
            .where(and(eq(items.id, old.id), eq(items.orgId, org.id)));
          savedIds.push(old.id);
        } else {
          const [row] = await tx.insert(items).values({ ...r.row, sortOrder: r.input.sortOrder ?? next++, orgId: org.id, createdBy: me.username, updatedBy: me.username }).returning({ id: items.id });
          savedIds.push(row.id);
        }
      }
    });
  } catch (e) {
    unique(e, "A product with this name and size, or this code,");
  }
  const all = await listItems(org.id, { includeInactive: true, type: "all" });
  return savedIds.map((id) => all.find((i) => i.id === id)!);
}

/** Hard delete only for items never used; otherwise the caller should deactivate. */
export async function deleteItem(me: Who, id: number) {
  const db = await getDb();
  if ((await usedItemIds(db, me.orgId, [id])).size)
    throw new ApiError(409, "in_use", "This item is used in projections, stock, sales or recipes — deactivate it instead");
  await db.delete(items).where(and(eq(items.id, id), eq(items.orgId, me.orgId)));
}

async function anyFractional(db: Executor, orgId: number, itemIds: number[], checks: FractionalQuantityCheck[]) {
  if (!itemIds.length) return false;
  return (await Promise.all(checks.map((c) => c(db, orgId, itemIds)))).some(Boolean);
}

/** Persist a new display/print order (ids top to bottom). */
export async function reorderItems(me: Who, ids: number[]) {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++)
      await tx.update(items).set({ sortOrder: i, updatedBy: me.username, updatedAt: sql`now()` }).where(and(eq(items.id, ids[i]), eq(items.orgId, org.id)));
  });
}

// ---------------- units ----------------
export async function createUnit(me: Who, input: z.infer<typeof UnitInput>): Promise<UnitDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  try {
    const [u] = await db.insert(units).values({ ...input, orgId: org.id, createdBy: me.username, updatedBy: me.username }).returning();
    return { id: u.id, code: u.code, name: u.name, nameLocal: u.nameLocal, allowDecimal: u.allowDecimal, active: u.active, updatedBy: u.updatedBy, updatedAt: u.updatedAt.toISOString() };
  } catch (e) {
    unique(e, "A unit with this code");
  }
}

export async function updateUnit(me: Who, id: number, input: z.infer<typeof UnitInput>, fractional: FractionalQuantityCheck[]): Promise<UnitDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  if (!input.allowDecimal) {
    const ofUnit = (await db.select({ id: items.id }).from(items).where(and(eq(items.orgId, org.id), eq(items.unitId, id)))).map((r) => r.id);
    if (await anyFractional(db, org.id, ofUnit, fractional)) throw new ApiError(409, "unit_in_use", "Decimal quantities are already recorded in this unit");
  }
  try {
    const [u] = await db.update(units).set({ ...input, updatedBy: me.username, updatedAt: sql`now()` }).where(and(eq(units.id, id), eq(units.orgId, org.id))).returning();
    if (!u) throw new ApiError(404, "not_found", "Unit not found");
    return { id: u.id, code: u.code, name: u.name, nameLocal: u.nameLocal, allowDecimal: u.allowDecimal, active: u.active, updatedBy: u.updatedBy, updatedAt: u.updatedAt.toISOString() };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    unique(e, "A unit with this code");
  }
}

// ---------------- categories ----------------
async function listCategories(orgId: number): Promise<CategoryDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(itemCategories).where(eq(itemCategories.orgId, orgId)).orderBy(itemCategories.sortOrder, itemCategories.id);
  return rows.map(toCategoryDTO);
}

export async function createCategory(me: Who, input: z.infer<typeof CategoryInput>): Promise<CategoryDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  try {
    const [c] = await db.insert(itemCategories).values({ ...input, sortOrder: input.sortOrder ?? 0, orgId: org.id, createdBy: me.username, updatedBy: me.username }).returning();
    return toCategoryDTO(c);
  } catch (e) {
    unique(e, "A category with this name");
  }
}

export async function updateCategory(me: Who, id: number, input: z.infer<typeof CategoryInput>): Promise<CategoryDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  try {
    const [c] = await db
      .update(itemCategories)
      .set({ ...input, updatedBy: me.username, updatedAt: sql`now()` })
      .where(and(eq(itemCategories.id, id), eq(itemCategories.orgId, org.id)))
      .returning();
    if (!c) throw new ApiError(404, "not_found", "Category not found");
    return toCategoryDTO(c);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    unique(e, "A category with this name");
  }
}

export async function deleteCategory(me: Who, id: number) {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  // items in it simply become uncategorised
  await db.update(items).set({ categoryId: null }).where(and(eq(items.categoryId, id), eq(items.orgId, org.id)));
  await db.delete(itemCategories).where(and(eq(itemCategories.id, id), eq(itemCategories.orgId, org.id)));
}

function toCategoryDTO(c: typeof itemCategories.$inferSelect): CategoryDTO {
  return { id: c.id, itemType: c.itemType, name: c.name, nameLocal: c.nameLocal, sortOrder: c.sortOrder, updatedBy: c.updatedBy, updatedAt: c.updatedAt.toISOString() };
}

// ---------------- storage locations ----------------
const toStorageDTO = (st: typeof storageLocations.$inferSelect): StorageDTO => ({
  id: st.id,
  code: st.code,
  name: st.name,
  nameLocal: st.nameLocal,
  condition: st.condition,
  active: st.active,
  updatedBy: st.updatedBy,
  updatedAt: st.updatedAt.toISOString(),
});

async function listStorages(orgId: number): Promise<StorageDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(storageLocations).where(eq(storageLocations.orgId, orgId)).orderBy(storageLocations.id);
  return rows.map(toStorageDTO);
}

export async function createStorage(me: Who, input: z.infer<typeof StorageInput>): Promise<StorageDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  try {
    const [st] = await db.insert(storageLocations).values({ ...input, orgId: org.id, createdBy: me.username, updatedBy: me.username }).returning();
    return toStorageDTO(st);
  } catch (e) {
    unique(e, "A storage location with this code");
  }
}

/** Storage locations are deactivated, not deleted (items and future stock records point at them). */
export async function updateStorage(me: Who, id: number, input: z.infer<typeof StorageInput>): Promise<StorageDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  try {
    const [st] = await db
      .update(storageLocations)
      .set({ ...input, updatedBy: me.username, updatedAt: sql`now()` })
      .where(and(eq(storageLocations.id, id), eq(storageLocations.orgId, org.id)))
      .returning();
    if (!st) throw new ApiError(404, "not_found", "Storage location not found");
    return toStorageDTO(st);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    unique(e, "A storage location with this code");
  }
}
