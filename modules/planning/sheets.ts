import "server-only";
import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { ApiError, type Executor, getDb, getOrg, type Who } from "@/modules/platform";
import { projectionLines, projectionSheets } from "./schema";
import { type OrgDTO, validateQtyNumber } from "@/modules/platform/client";
import type { LineDTO, SheetBundle, SheetDTO } from "./types";
import { listItems, listUnits } from "@/modules/catalog";

function toSheetDTO(s: typeof projectionSheets.$inferSelect): SheetDTO {
  return {
    id: s.id,
    period: s.period,
    status: s.status,
    hasImage: !!s.sourceImagePath,
    updatedAt: s.updatedAt.toISOString(),
    submittedAt: s.submittedAt?.toISOString() ?? null,
  };
}

/** Loads (or creates, as an empty draft) the organization's sheet for a month. */
/** `by` = username recorded as creator. */
export async function getOrCreateSheet(who: Who, period: string): Promise<SheetBundle> {
  const by = who.username;
  const db = await getDb();
  const org = await getOrg(who.orgId);
  await db
    .insert(projectionSheets)
    .values({ orgId: org.id, period, createdBy: by })
    .onConflictDoNothing();
  const [sheet] = await db
    .select()
    .from(projectionSheets)
    .where(and(eq(projectionSheets.orgId, org.id), eq(projectionSheets.period, period)));
  return bundleFor(org, sheet);
}

export async function getSheetById(orgId: number, sheetId: number) {
  const db = await getDb();
  const org = await getOrg(orgId);
  const [sheet] = await db
    .select()
    .from(projectionSheets)
    .where(and(eq(projectionSheets.id, sheetId), eq(projectionSheets.orgId, org.id)));
  if (!sheet) throw new ApiError(404, "not_found", "Sheet not found");
  return { org, sheet };
}

async function bundleFor(org: OrgDTO, sheet: typeof projectionSheets.$inferSelect): Promise<SheetBundle> {
  const db = await getDb();
  const lineRows = await db
    .select()
    .from(projectionLines)
    .where(eq(projectionLines.sheetId, sheet.id))
    .orderBy(asc(projectionLines.position), asc(projectionLines.id));
  return {
    org,
    units: await listUnits(org.id),
    // an item deactivated after being projected must still show on that month's sheet
    items: await listItems(org.id, { alsoIds: lineRows.map((l) => l.itemId) }),
    sheet: toSheetDTO(sheet),
    lines: lineRows.map((l) => ({
      itemId: l.itemId,
      qty: Number(l.qty),
      source: l.source,
      confidence: l.confidence,
      needsReview: l.needsReview,
    })),
  };
}

/**
 * Autosave: the client sends the full list in display order. Rows not in the list are
 * deleted; the rest are upserted (keeps created_at for audit).
 */
export async function saveLines(who: Who, sheetId: number, lines: LineDTO[]): Promise<SheetDTO> {
  const by = who.username;
  const db = await getDb();
  const { org, sheet } = await getSheetById(who.orgId, sheetId);
  if (sheet.status !== "draft") throw new ApiError(409, "submitted", "Sheet is already submitted");

  const itemMap = new Map((await listItems(org.id, { alsoIds: lines.map((l) => l.itemId) })).map((i) => [i.id, i]));
  const seen = new Set<number>();
  for (const l of lines) {
    const it = itemMap.get(l.itemId);
    if (!it) throw new ApiError(422, "unknown_item", `Unknown item ${l.itemId}`);
    if (seen.has(l.itemId)) throw new ApiError(422, "duplicate_item", `${it.name} appears twice`);
    seen.add(l.itemId);
    const v = validateQtyNumber(l.qty, it.allowDecimal);
    if (!v.ok) throw new ApiError(422, `qty_${v.error}`, `Invalid quantity for ${it.name}`);
  }

  return db.transaction(async (tx) => {
    const ids = lines.map((l) => l.itemId);
    await tx
      .delete(projectionLines)
      .where(
        ids.length
          ? and(eq(projectionLines.sheetId, sheetId), notInArray(projectionLines.itemId, ids))
          : eq(projectionLines.sheetId, sheetId),
      );
    if (lines.length) {
      await tx
        .insert(projectionLines)
        .values(
          lines.map((l, i) => ({
            sheetId,
            itemId: l.itemId,
            qty: l.qty.toFixed(2),
            source: l.source,
            confidence: l.confidence,
            needsReview: l.needsReview,
            position: i,
            createdBy: by,
          })),
        )
        .onConflictDoUpdate({
          target: [projectionLines.sheetId, projectionLines.itemId],
          set: {
            qty: sql`excluded.qty`,
            source: sql`excluded.source`,
            confidence: sql`excluded.confidence`,
            needsReview: sql`excluded.needs_review`,
            position: sql`excluded.position`,
            updatedAt: sql`now()`,
          },
        });
    }
    const [updated] = await tx
      .update(projectionSheets)
      .set({ updatedAt: sql`now()` })
      .where(eq(projectionSheets.id, sheetId))
      .returning();
    return toSheetDTO(updated);
  });
}

export async function submitSheet(who: Who, sheetId: number): Promise<SheetDTO> {
  const by = who.username;
  const db = await getDb();
  const { sheet } = await getSheetById(who.orgId, sheetId);
  // a retried submit (power cut / network drop after the first one landed) just confirms it
  if (sheet.status === "submitted") return toSheetDTO(sheet);
  const lines = await db.select().from(projectionLines).where(eq(projectionLines.sheetId, sheetId));
  if (!lines.length) throw new ApiError(422, "empty", "Add at least one item before submitting");
  if (lines.some((l) => l.needsReview))
    throw new ApiError(422, "needs_review", "Some rows still need review");
  const [updated] = await db
    .update(projectionSheets)
    .set({ status: "submitted", submittedAt: sql`now()`, submittedBy: by, updatedAt: sql`now()` })
    .where(eq(projectionSheets.id, sheetId))
    .returning();
  return toSheetDTO(updated);
}

/** A submitted month back to draft, so it can be corrected (an approved change request). */
export async function reopenSheet(who: Who, sheetId: number): Promise<SheetDTO> {
  const { sheet } = await getSheetById(who.orgId, sheetId);
  if (sheet.status !== "submitted") return toSheetDTO(sheet);
  const db = await getDb();
  const [updated] = await db
    .update(projectionSheets)
    .set({ status: "draft", submittedAt: null, submittedBy: null, updatedAt: sql`now()` })
    .where(eq(projectionSheets.id, sheetId))
    .returning();
  return toSheetDTO(updated);
}

export async function setSourceImage(sheetId: number, filePath: string | null) {
  const db = await getDb();
  await db
    .update(projectionSheets)
    .set({ sourceImagePath: filePath, updatedAt: sql`now()` })
    .where(eq(projectionSheets.id, sheetId));
}

/** Projected quantity per product for a month (draft or submitted). */
export async function projectedQty(db: Executor, orgId: number, period: string): Promise<Map<number, number>> {
  const rows = await db
    .select({ itemId: projectionLines.itemId, qty: projectionLines.qty })
    .from(projectionLines)
    .innerJoin(projectionSheets, eq(projectionSheets.id, projectionLines.sheetId))
    .where(and(eq(projectionSheets.orgId, orgId), eq(projectionSheets.period, period)));
  return new Map(rows.map((r) => [r.itemId, Number(r.qty)]));
}

/** Any projected quantity of these items with decimals? (see catalog FractionalQuantityCheck) */
export async function hasFractionalProjection(db: Executor, orgId: number, itemIds: number[]): Promise<boolean> {
  const [r] = await db
    .select({ n: sql<number>`count(*)` })
    .from(projectionLines)
    .innerJoin(projectionSheets, eq(projectionSheets.id, projectionLines.sheetId))
    .where(and(eq(projectionSheets.orgId, orgId), inArray(projectionLines.itemId, itemIds), sql`${projectionLines.qty} <> trunc(${projectionLines.qty})`));
  return Number(r.n) > 0;
}
