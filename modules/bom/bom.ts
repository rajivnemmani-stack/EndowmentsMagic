import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, type Executor, getDb } from "@/modules/platform";
import { bomLines, boms } from "./schema";
import { items } from "@/modules/catalog/schema";
import type { Actor } from "@/modules/identity";
import type { BomDTO, BomSummaryDTO } from "./types";

/**
 * Bill of materials, versioned:
 *   draft ──activate──▶ active ──(next version activated)──▶ archived
 * Only drafts are editable; "change the recipe" = start a new draft (a copy of the active one).
 */

export const BomDraftInput = z.object({
  outputQty: z.number().positive("Batch size must be more than 0").max(1_000_000),
  notes: z.string().trim().max(1000).nullish().transform((v) => v || null),
  lines: z
    .array(
      z.object({
        componentId: z.number().int().positive(),
        qty: z.number().positive("Quantity must be more than 0").max(1_000_000),
        wastagePct: z.number().min(0).max(99.99, "Wastage must be under 100%").default(0),
        notes: z.string().trim().max(200).nullish().transform((v) => v || null),
      }),
    )
    .max(300),
});

const COMPONENT_TYPES = ["raw_material", "packing_material"] as const;

async function loadBom(orgId: number, bomId: number) {
  const db = await getDb();
  const [bom] = await db.select().from(boms).where(and(eq(boms.id, bomId), eq(boms.orgId, orgId)));
  if (!bom) throw new ApiError(404, "not_found", "Bill of materials not found");
  return bom;
}

/**
 * Port: how many production runs used each recipe version. Implemented by inventory (which records
 * production) and passed in by the caller, so this module doesn't depend on inventory.
 */
export type RecipeRuns = (db: Executor, bomIds: number[]) => Promise<Map<number, number>>;

async function toDTOs(rows: (typeof boms.$inferSelect)[], runsOf: RecipeRuns): Promise<BomDTO[]> {
  if (!rows.length) return [];
  const db = await getDb();
  const lines = await db
    .select()
    .from(bomLines)
    .where(inArray(bomLines.bomId, rows.map((b) => b.id)))
    .orderBy(asc(bomLines.position), asc(bomLines.id));
  const runs = await runsOf(db, rows.map((b) => b.id));
  return rows.map((b) => ({
    id: b.id,
    itemId: b.itemId,
    version: b.version,
    status: b.status,
    outputQty: Number(b.outputQty),
    notes: b.notes,
    createdBy: b.createdBy,
    activatedBy: b.activatedBy,
    activatedAt: b.activatedAt?.toISOString() ?? null,
    updatedAt: b.updatedAt.toISOString(),
    productionRuns: runs.get(b.id) ?? 0,
    lines: lines
      .filter((l) => l.bomId === b.id)
      .map((l) => ({ componentId: l.componentId, qty: Number(l.qty), wastagePct: Number(l.wastagePct), notes: l.notes })),
  }));
}

export async function bomSummaries(me: Actor): Promise<BomSummaryDTO[]> {
  const db = await getDb();
  const rows = await db
    .select({
      itemId: boms.itemId,
      activeVersion: sql<number | null>`max(case when ${boms.status} = 'active' then ${boms.version} end)`,
      hasDraft: sql<boolean>`bool_or(${boms.status} = 'draft')`,
      componentCount: sql<number>`count(${bomLines.id}) filter (where ${boms.status} = 'active')`,
    })
    .from(boms)
    .leftJoin(bomLines, eq(bomLines.bomId, boms.id))
    .where(eq(boms.orgId, me.orgId))
    .groupBy(boms.itemId);
  return rows.map((r) => ({
    itemId: r.itemId,
    activeVersion: r.activeVersion === null ? null : Number(r.activeVersion),
    hasDraft: !!r.hasDraft,
    componentCount: Number(r.componentCount),
  }));
}

/** All versions of one product's BOM, newest first. */
export async function bomsForItem(me: Actor, itemId: number, runsOf: RecipeRuns): Promise<BomDTO[]> {
  const db = await getDb();
  return toDTOs(await db.select().from(boms).where(and(eq(boms.orgId, me.orgId), eq(boms.itemId, itemId))).orderBy(desc(boms.version)), runsOf);
}

/** Start a new draft version (copy of `fromBomId`, or of the active version, or empty). Returns the existing draft if there is one. */
export async function createDraft(me: Actor, itemId: number, runsOf: RecipeRuns, fromBomId?: number): Promise<BomDTO> {
  const db = await getDb();
  const [product] = await db.select().from(items).where(and(eq(items.id, itemId), eq(items.orgId, me.orgId)));
  if (!product) throw new ApiError(404, "not_found", "Product not found");
  if (product.itemType !== "finished_good") throw new ApiError(422, "not_product", "Bills of materials are for finished goods");

  const versions = await db.select().from(boms).where(eq(boms.itemId, itemId)).orderBy(desc(boms.version));
  const existingDraft = versions.find((b) => b.status === "draft");
  if (existingDraft) return (await toDTOs([existingDraft], runsOf))[0];
  const source = fromBomId ? versions.find((b) => b.id === fromBomId) : versions.find((b) => b.status === "active");

  const id = await db.transaction(async (tx) => {
    const [draft] = await tx
      .insert(boms)
      .values({
        orgId: me.orgId,
        updatedBy: me.username,
        itemId,
        version: (versions[0]?.version ?? 0) + 1,
        status: "draft",
        outputQty: source?.outputQty ?? "1",
        notes: source?.notes ?? null,
        createdBy: me.username,
      })
      .returning();
    if (source) {
      const lines = await tx.select().from(bomLines).where(eq(bomLines.bomId, source.id));
      if (lines.length)
        await tx.insert(bomLines).values(lines.map(({ id: _id, ...l }) => ({ ...l, bomId: draft.id }))); // eslint-disable-line @typescript-eslint/no-unused-vars
    }
    return draft.id;
  });
  return (await toDTOs([await loadBom(me.orgId, id)], runsOf))[0];
}

export async function saveDraft(me: Actor, bomId: number, input: z.infer<typeof BomDraftInput>, runsOf: RecipeRuns): Promise<BomDTO> {
  const bom = await loadBom(me.orgId, bomId);
  if (bom.status !== "draft") throw new ApiError(409, "locked", "Only a draft can be edited — start a new version");
  const db = await getDb();

  const ids = input.lines.map((l) => l.componentId);
  if (new Set(ids).size !== ids.length) throw new ApiError(422, "duplicate", "A material appears twice — combine it into one line");
  if (ids.length) {
    const comps = await db.select().from(items).where(and(eq(items.orgId, me.orgId), inArray(items.id, ids)));
    for (const id of ids) {
      const c = comps.find((x) => x.id === id);
      if (!c) throw new ApiError(422, "unknown_component", `Unknown material ${id}`);
      if (!(COMPONENT_TYPES as readonly string[]).includes(c.itemType))
        throw new ApiError(422, "bad_component", `${c.name} is not a raw or packing material`);
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .update(boms)
      .set({ outputQty: String(input.outputQty), notes: input.notes, updatedBy: me.username, updatedAt: sql`now()` })
      .where(eq(boms.id, bomId));
    await tx.delete(bomLines).where(eq(bomLines.bomId, bomId));
    if (input.lines.length)
      await tx.insert(bomLines).values(
        input.lines.map((l, i) => ({
          bomId,
          componentId: l.componentId,
          qty: String(l.qty),
          wastagePct: String(l.wastagePct),
          notes: l.notes,
          position: i,
        })),
      );
  });
  return (await toDTOs([await loadBom(me.orgId, bomId)], runsOf))[0];
}

/** One version, with its lines. */
export async function getBom(me: Actor, bomId: number, runsOf: RecipeRuns): Promise<BomDTO> {
  return (await toDTOs([await loadBom(me.orgId, bomId)], runsOf))[0];
}

/** Make a draft the product's recipe; the previous active version is archived (kept for history). */
export async function activate(me: Actor, bomId: number): Promise<void> {
  const bom = await loadBom(me.orgId, bomId);
  if (bom.status !== "draft") throw new ApiError(409, "not_draft", "Only a draft can be activated");
  const db = await getDb();
  const lines = await db
    .select({ name: items.name, active: items.active })
    .from(bomLines)
    .innerJoin(items, eq(items.id, bomLines.componentId))
    .where(eq(bomLines.bomId, bomId));
  if (!lines.length) throw new ApiError(422, "empty", "Add at least one material before activating");
  const inactive = lines.filter((l) => !l.active).map((l) => l.name);
  if (inactive.length) throw new ApiError(422, "inactive_component", `Inactive materials: ${inactive.join(", ")} — replace or reactivate them`);
  await db.transaction(async (tx) => {
    await tx
      .update(boms)
      .set({ status: "archived", updatedBy: me.username, updatedAt: sql`now()` })
      .where(and(eq(boms.itemId, bom.itemId), eq(boms.status, "active")));
    await tx
      .update(boms)
      .set({ status: "active", activatedBy: me.username, activatedAt: sql`now()`, updatedBy: me.username, updatedAt: sql`now()` })
      .where(eq(boms.id, bomId));
  });
}

/**
 * Delete a version. Drafts: always. Active/old versions: only if no production run ever used them —
 * otherwise production history would point at a recipe that no longer exists (retire it instead).
 */
export async function deleteBom(me: Actor, bomId: number, runsOf: RecipeRuns): Promise<void> {
  const bom = await loadBom(me.orgId, bomId);
  const db = await getDb();
  if (bom.status !== "draft") {
    if ((await runsOf(db, [bomId])).get(bomId)) throw new ApiError(409, "in_use", "This recipe was used in production, so it is kept for history. Use “Stop using” instead.");
  }
  await db.transaction(async (tx) => {
    await tx.delete(bomLines).where(eq(bomLines.bomId, bomId));
    await tx.delete(boms).where(eq(boms.id, bomId));
  });
}

/** Stop using the active recipe without a replacement: it becomes an old version; the product has no recipe. */
export async function retire(me: Actor, bomId: number): Promise<void> {
  const bom = await loadBom(me.orgId, bomId);
  if (bom.status !== "active") throw new ApiError(409, "not_active", "Only the active recipe can be retired");
  const db = await getDb();
  await db.update(boms).set({ status: "archived", updatedBy: me.username, updatedAt: sql`now()` }).where(eq(boms.id, bomId));
}
