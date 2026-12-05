import "server-only";
import { sql } from "drizzle-orm";
import { docSequences } from "./schema";
import { fyOf } from "./dates";
import type { Tx } from "./db";

/**
 * Next running number for a document type, e.g. PO-2026-0007 (2026 = financial year 2026-27).
 * Runs inside the caller's transaction: if the document isn't saved, the number isn't used up
 * (no gaps from failed saves; the upsert row-lock serialises concurrent requests).
 */
export async function nextDocNo(tx: Tx, orgId: number, prefix: string, onDate: string): Promise<string> {
  const fy = fyOf(Number(onDate.slice(0, 4)), Number(onDate.slice(5, 7)));
  const [row] = await tx
    .insert(docSequences)
    .values({ orgId, prefix, fy, last: 1 })
    .onConflictDoUpdate({ target: [docSequences.orgId, docSequences.prefix, docSequences.fy], set: { last: sql`${docSequences.last} + 1` } })
    .returning({ last: docSequences.last });
  return `${prefix}-${fy}-${String(row.last).padStart(4, "0")}`;
}
