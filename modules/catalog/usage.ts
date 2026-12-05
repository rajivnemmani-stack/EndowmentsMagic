import "server-only";
import { sql } from "drizzle-orm";
import { queryRows, type Executor } from "@/modules/platform";

/**
 * "Is this item used anywhere?" without the catalog knowing who uses items: every foreign key
 * that points at items(id) is read from the database itself, so a module added later is covered
 * automatically. Used items are deactivated, never deleted.
 */
async function itemReferences(db: Executor) {
  return queryRows<{ table_name: string; column_name: string }>(
    db,
    sql`select kcu.table_name, kcu.column_name
        from information_schema.referential_constraints rc
        join information_schema.key_column_usage kcu on kcu.constraint_name = rc.constraint_name and kcu.constraint_schema = rc.constraint_schema
        join information_schema.constraint_column_usage ccu on ccu.constraint_name = rc.unique_constraint_name and ccu.constraint_schema = rc.unique_constraint_schema
        where ccu.table_name = 'items' and ccu.column_name = 'id' and kcu.table_schema = current_schema()`,
  );
}

/** Ids of the entity's items that any record refers to. */
export async function usedItemIds(db: Executor, orgId: number, onlyIds?: number[]): Promise<Set<number>> {
  const refs = await itemReferences(db);
  if (!refs.length) return new Set();
  const scope = onlyIds?.length
    ? sql`select id from items where org_id = ${orgId} and id in (${sql.join(onlyIds.map((i) => sql`${i}`), sql`, `)})`
    : sql`select id from items where org_id = ${orgId}`;
  const parts = refs.map((r) => sql`select ${sql.identifier(r.column_name)} as id from ${sql.identifier(r.table_name)} where ${sql.identifier(r.column_name)} in (${scope})`);
  const rows = await queryRows<{ id: number }>(db, sql.join(parts, sql` union `));
  return new Set(rows.map((r) => Number(r.id)));
}

/**
 * Port: does any record hold a fractional quantity of these items? Implemented by the modules
 * that record quantities and passed in by the caller (dependency inversion), so a unit can't be
 * switched to whole numbers once 120.5 kg has been recorded.
 */
export type FractionalQuantityCheck = (db: Executor, orgId: number, itemIds: number[]) => Promise<boolean>;
