import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Executor, Tx } from "@/modules/platform";
import { clients, suppliers } from "./schema";

/** What other modules need to know about a vendor or client (read model): never the tables. */
export interface PartyFact {
  id: number;
  name: string;
  phone: string | null;
  active: boolean;
}
export type PartyKind = "supplier" | "client";

const table = (k: PartyKind) => (k === "supplier" ? suppliers : clients);

/** Vendors or clients of the entity by id (missing / other entity's ids are simply absent). */
export async function partyFacts(db: Executor, orgId: number, kind: PartyKind, ids: number[]): Promise<Map<number, PartyFact>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const t = table(kind);
  const rows = await db.select({ id: t.id, name: t.name, phone: t.phone, active: t.active }).from(t).where(and(eq(t.orgId, orgId), inArray(t.id, unique)));
  return new Map(rows.map((r) => [r.id, r]));
}

/** One vendor or client of the entity, or undefined. */
export async function partyFact(db: Executor, orgId: number, kind: PartyKind, id: number): Promise<PartyFact | undefined> {
  return (await partyFacts(db, orgId, kind, [id])).get(id);
}

/** Hold one client's row until the transaction ends: their money is changed one thing at a time. */
export async function lockClient(tx: Tx, orgId: number, id: number): Promise<void> {
  await tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, id), eq(clients.orgId, orgId))).for("update");
}
