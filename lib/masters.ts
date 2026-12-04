import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { itemCategories, items, organizations, projectionLines, storageLocations, units } from "@/db/schema";
import { ApiError, currentOrg, listItems, listUnits } from "./repo";
import type { CategoryDTO, ItemDTO, OrgDTO, StorageDTO, UnitDTO } from "./types";

/**
 * Master data (items, units, categories, organization settings).
 * Rule of thumb for an ERP: anything referenced by transactions is deactivated, never deleted,
 * so past months keep pointing at real rows.
 */

const name = z.string().trim().min(1, "Required").max(120);
const optional = z
  .string()
  .trim()
  .max(120)
  .nullish()
  .transform((v) => (v ? v : null));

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

export const OrgInput = z.object({
  name,
  nameLocal: optional,
  orgType: z.enum(["temple", "retail", "restaurant", "manufacturing", "other"]),
  localLanguage: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}$/)
    .nullish()
    .transform((v) => v || null),
  logoUrl: z.string().trim().max(500).nullish().transform((v) => v || null),
  bannerUrl: z.string().trim().max(500).nullish().transform((v) => v || null),
  brandColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullish()
    .transform((v) => v || null),
  labels: z.record(z.string(), z.record(z.string(), z.string().max(80))).default({}),
});

function unique(e: unknown, what: string): never {
  const msg = String((e as { cause?: { message?: string }; message?: string })?.cause?.message ?? (e as Error)?.message ?? e);
  if (/unique|duplicate/i.test(msg)) throw new ApiError(409, "duplicate", `${what} already exists`);
  throw e;
}

// ---------------- items ----------------

export interface MastersBundle {
  org: OrgDTO;
  items: ItemDTO[];
  units: UnitDTO[];
  categories: CategoryDTO[];
  storages: StorageDTO[];
  /** ids of items referenced by any projection — these can only be deactivated, never deleted */
  inUse: number[];
}

export async function itemsForAdmin(): Promise<MastersBundle> {
  const db = await getDb();
  const org = await currentOrg();
  const used = await db
    .selectDistinct({ id: projectionLines.itemId })
    .from(projectionLines)
    .innerJoin(items, eq(items.id, projectionLines.itemId))
    .where(eq(items.orgId, org.id));
  return {
    org,
    items: await listItems(org.id, { includeInactive: true, type: "all" }),
    units: await listUnits(org.id),
    categories: await listCategories(org.id),
    storages: await listStorages(org.id),
    inUse: used.map((u) => u.id),
  };
}

async function assertRefs(orgId: number, unitId: number, categoryId: number | null, storageId: number | null = null) {
  const db = await getDb();
  const [u] = await db.select().from(units).where(and(eq(units.id, unitId), eq(units.orgId, orgId)));
  if (!u) throw new ApiError(422, "bad_unit", "Pick a unit");
  if (categoryId) {
    const [c] = await db.select().from(itemCategories).where(and(eq(itemCategories.id, categoryId), eq(itemCategories.orgId, orgId)));
    if (!c) throw new ApiError(422, "bad_category", "Unknown category");
  }
  if (storageId) {
    const [st] = await db.select().from(storageLocations).where(and(eq(storageLocations.id, storageId), eq(storageLocations.orgId, orgId)));
    if (!st) throw new ApiError(422, "bad_storage", "Unknown storage location");
  }
}

export async function createItem(input: z.infer<typeof ItemInput>): Promise<ItemDTO> {
  const db = await getDb();
  const org = await currentOrg();
  await assertRefs(org.id, input.unitId, input.categoryId, input.storageId);
  const sortOrder =
    input.sortOrder ??
    ((
      await db
        .select({ m: sql<number>`coalesce(max(${items.sortOrder}), -1)` })
        .from(items)
        .where(and(eq(items.orgId, org.id), eq(items.itemType, input.itemType)))
    )[0].m + 1);
  try {
    const [row] = await db.insert(items).values({ ...input, sortOrder, orgId: org.id }).returning();
    return (await listItems(org.id, { includeInactive: true, type: "all" })).find((i) => i.id === row.id)!;
  } catch (e) {
    unique(e, "An item with this name or code");
  }
}

export async function updateItem(id: number, input: z.infer<typeof ItemInput>): Promise<ItemDTO> {
  const db = await getDb();
  const org = await currentOrg();
  await assertRefs(org.id, input.unitId, input.categoryId, input.storageId);
  const [existing] = await db.select().from(items).where(and(eq(items.id, id), eq(items.orgId, org.id)));
  if (!existing) throw new ApiError(404, "not_found", "Item not found");
  if (existing.itemType !== input.itemType) {
    const [used] = await db.select({ n: sql<number>`count(*)` }).from(projectionLines).where(eq(projectionLines.itemId, id));
    if (Number(used.n) > 0) throw new ApiError(409, "in_use", "This item has projections; its type can't change");
  }
  if (existing.unitId !== input.unitId) {
    // changing kg → pcs would make existing 120.50 projections invalid; block if decimals are in use
    const [u] = await db.select().from(units).where(eq(units.id, input.unitId));
    if (!u.allowDecimal) {
      const [hasDecimals] = await db
        .select({ n: sql<number>`count(*)` })
        .from(projectionLines)
        .where(and(eq(projectionLines.itemId, id), sql`${projectionLines.qty} <> trunc(${projectionLines.qty})`));
      if (Number(hasDecimals.n) > 0)
        throw new ApiError(409, "unit_in_use", "This item has decimal quantities recorded; pick a unit that allows decimals");
    }
  }
  try {
    await db
      .update(items)
      .set({ ...input, sortOrder: input.sortOrder ?? existing.sortOrder, updatedAt: sql`now()` })
      .where(eq(items.id, id));
  } catch (e) {
    unique(e, "An item with this name or code");
  }
  return (await listItems(org.id, { includeInactive: true, type: "all" })).find((i) => i.id === id)!;
}

/** Hard delete only for items never used; otherwise the caller should deactivate. */
export async function deleteItem(id: number) {
  const db = await getDb();
  const org = await currentOrg();
  const [used] = await db.select({ n: sql<number>`count(*)` }).from(projectionLines).where(eq(projectionLines.itemId, id));
  if (Number(used.n) > 0) throw new ApiError(409, "in_use", "This item is used in projections — deactivate it instead");
  await db.delete(items).where(and(eq(items.id, id), eq(items.orgId, org.id)));
}

/** Persist a new display/print order (ids top to bottom). */
export async function reorderItems(ids: number[]) {
  const db = await getDb();
  const org = await currentOrg();
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++)
      await tx.update(items).set({ sortOrder: i }).where(and(eq(items.id, ids[i]), eq(items.orgId, org.id)));
  });
}

// ---------------- units ----------------

export async function createUnit(input: z.infer<typeof UnitInput>): Promise<UnitDTO> {
  const db = await getDb();
  const org = await currentOrg();
  try {
    const [u] = await db.insert(units).values({ ...input, orgId: org.id }).returning();
    return { id: u.id, code: u.code, name: u.name, nameLocal: u.nameLocal, allowDecimal: u.allowDecimal, active: u.active };
  } catch (e) {
    unique(e, "A unit with this code");
  }
}

export async function updateUnit(id: number, input: z.infer<typeof UnitInput>): Promise<UnitDTO> {
  const db = await getDb();
  const org = await currentOrg();
  if (!input.allowDecimal) {
    const [hasDecimals] = await db
      .select({ n: sql<number>`count(*)` })
      .from(projectionLines)
      .innerJoin(items, eq(items.id, projectionLines.itemId))
      .where(and(eq(items.unitId, id), sql`${projectionLines.qty} <> trunc(${projectionLines.qty})`));
    if (Number(hasDecimals.n) > 0)
      throw new ApiError(409, "unit_in_use", "Decimal quantities are already recorded in this unit");
  }
  try {
    const [u] = await db.update(units).set(input).where(and(eq(units.id, id), eq(units.orgId, org.id))).returning();
    if (!u) throw new ApiError(404, "not_found", "Unit not found");
    return { id: u.id, code: u.code, name: u.name, nameLocal: u.nameLocal, allowDecimal: u.allowDecimal, active: u.active };
  } catch (e) {
    if (e instanceof ApiError) throw e;
    unique(e, "A unit with this code");
  }
}

// ---------------- categories ----------------

export async function listCategories(orgId: number): Promise<CategoryDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(itemCategories).where(eq(itemCategories.orgId, orgId)).orderBy(itemCategories.sortOrder, itemCategories.id);
  return rows.map(toCategoryDTO);
}

export async function createCategory(input: z.infer<typeof CategoryInput>): Promise<CategoryDTO> {
  const db = await getDb();
  const org = await currentOrg();
  try {
    const [c] = await db.insert(itemCategories).values({ ...input, sortOrder: input.sortOrder ?? 0, orgId: org.id }).returning();
    return toCategoryDTO(c);
  } catch (e) {
    unique(e, "A category with this name");
  }
}

export async function updateCategory(id: number, input: z.infer<typeof CategoryInput>): Promise<CategoryDTO> {
  const db = await getDb();
  const org = await currentOrg();
  try {
    const [c] = await db
      .update(itemCategories)
      .set(input)
      .where(and(eq(itemCategories.id, id), eq(itemCategories.orgId, org.id)))
      .returning();
    if (!c) throw new ApiError(404, "not_found", "Category not found");
    return toCategoryDTO(c);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    unique(e, "A category with this name");
  }
}

export async function deleteCategory(id: number) {
  const db = await getDb();
  const org = await currentOrg();
  // items in it simply become uncategorised
  await db.update(items).set({ categoryId: null }).where(and(eq(items.categoryId, id), eq(items.orgId, org.id)));
  await db.delete(itemCategories).where(and(eq(itemCategories.id, id), eq(itemCategories.orgId, org.id)));
}

function toCategoryDTO(c: typeof itemCategories.$inferSelect): CategoryDTO {
  return { id: c.id, itemType: c.itemType, name: c.name, nameLocal: c.nameLocal, sortOrder: c.sortOrder };
}

// ---------------- storage locations ----------------

const toStorageDTO = (st: typeof storageLocations.$inferSelect): StorageDTO => ({
  id: st.id,
  code: st.code,
  name: st.name,
  nameLocal: st.nameLocal,
  condition: st.condition,
  active: st.active,
});

export async function listStorages(orgId: number): Promise<StorageDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(storageLocations).where(eq(storageLocations.orgId, orgId)).orderBy(storageLocations.id);
  return rows.map(toStorageDTO);
}

export async function createStorage(input: z.infer<typeof StorageInput>): Promise<StorageDTO> {
  const db = await getDb();
  const org = await currentOrg();
  try {
    const [st] = await db.insert(storageLocations).values({ ...input, orgId: org.id }).returning();
    return toStorageDTO(st);
  } catch (e) {
    unique(e, "A storage location with this code");
  }
}

/** Storage locations are deactivated, not deleted (items and future stock records point at them). */
export async function updateStorage(id: number, input: z.infer<typeof StorageInput>): Promise<StorageDTO> {
  const db = await getDb();
  const org = await currentOrg();
  try {
    const [st] = await db
      .update(storageLocations)
      .set(input)
      .where(and(eq(storageLocations.id, id), eq(storageLocations.orgId, org.id)))
      .returning();
    if (!st) throw new ApiError(404, "not_found", "Storage location not found");
    return toStorageDTO(st);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    unique(e, "A storage location with this code");
  }
}

// ---------------- organization ----------------

export async function updateOrg(input: z.infer<typeof OrgInput>): Promise<OrgDTO> {
  const db = await getDb();
  const org = await currentOrg();
  await db
    .update(organizations)
    .set({ ...input, updatedAt: sql`now()` })
    .where(eq(organizations.id, org.id));
  return currentOrg();
}
