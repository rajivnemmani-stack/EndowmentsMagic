import "server-only";
import { and, asc, eq, inArray, notInArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { items, organizations, projectionLines, projectionSheets, units } from "@/db/schema";
import { validateQtyNumber } from "./qty";
import type { ItemType, ItemDTO, LineDTO, OrgDTO, SheetBundle, SheetDTO, UnitDTO } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function errorResponse(e: unknown) {
  if (e instanceof ApiError) return Response.json({ error: e.code, message: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "internal", message: "Something went wrong" }, { status: 500 });
}

/** MVP has no login yet: everything is attributed to the admin/EO of the configured organization. */
export const CURRENT_USER = "EO";

function toOrgDTO(o: typeof organizations.$inferSelect): OrgDTO {
  return {
    id: o.id,
    name: o.name,
    nameLocal: o.nameLocal,
    orgType: o.orgType,
    localLanguage: o.localLanguage,
    logoUrl: o.logoUrl,
    bannerUrl: o.bannerUrl,
    brandColor: o.brandColor,
    labels: o.labels ?? {},
  };
}

/** The organization this deployment serves (ORG_ID, else the first one). Multi-tenant login comes later. */
export async function currentOrg(): Promise<OrgDTO> {
  const db = await getDb();
  const id = process.env.ORG_ID ? Number(process.env.ORG_ID) : undefined;
  const rows = id
    ? await db.select().from(organizations).where(eq(organizations.id, id)).limit(1)
    : await db.select().from(organizations).orderBy(asc(organizations.id)).limit(1);
  if (!rows.length) throw new ApiError(500, "no_org", "No organization configured");
  return toOrgDTO(rows[0]);
}

/** Items with their unit, in display order. `ids` = also include these even if inactive. */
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
    .select({ item: items, unit: units })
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
    categoryId: item.categoryId,
    unitId: unit.id,
    unit: unit.code,
    allowDecimal: unit.allowDecimal,
    active: item.active,
    sortOrder: item.sortOrder,
    shelfLifeDays: item.shelfLifeDays,
    storageId: item.storageId,
  }));
}

export async function activeItems(orgId: number): Promise<ItemDTO[]> {
  return listItems(orgId);
}

export async function listUnits(orgId: number): Promise<UnitDTO[]> {
  const db = await getDb();
  const rows = await db.select().from(units).where(eq(units.orgId, orgId)).orderBy(asc(units.id));
  return rows.map((u) => ({ id: u.id, code: u.code, name: u.name, nameLocal: u.nameLocal, allowDecimal: u.allowDecimal, active: u.active }));
}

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
export async function getOrCreateSheet(period: string): Promise<SheetBundle> {
  const db = await getDb();
  const org = await currentOrg();
  await db
    .insert(projectionSheets)
    .values({ orgId: org.id, period, createdBy: CURRENT_USER })
    .onConflictDoNothing();
  const [sheet] = await db
    .select()
    .from(projectionSheets)
    .where(and(eq(projectionSheets.orgId, org.id), eq(projectionSheets.period, period)));
  return bundleFor(org, sheet);
}

export async function getSheetById(sheetId: number) {
  const db = await getDb();
  const org = await currentOrg();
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
export async function saveLines(sheetId: number, lines: LineDTO[]): Promise<SheetDTO> {
  const db = await getDb();
  const { org, sheet } = await getSheetById(sheetId);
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
            createdBy: CURRENT_USER,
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

export async function submitSheet(sheetId: number): Promise<SheetDTO> {
  const db = await getDb();
  const { sheet } = await getSheetById(sheetId);
  if (sheet.status !== "draft") throw new ApiError(409, "submitted", "Sheet is already submitted");
  const lines = await db.select().from(projectionLines).where(eq(projectionLines.sheetId, sheetId));
  if (!lines.length) throw new ApiError(422, "empty", "Add at least one item before submitting");
  if (lines.some((l) => l.needsReview))
    throw new ApiError(422, "needs_review", "Some rows still need review");
  const [updated] = await db
    .update(projectionSheets)
    .set({ status: "submitted", submittedAt: sql`now()`, updatedAt: sql`now()` })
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
