import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, email, getDb, optionalText, pan, phone, type Who } from "@/modules/platform";
import { clients } from "./schema";
import type { ClientDTO } from "./types";

/** Client master: who owes us money. */
export const ClientInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  contactPerson: optionalText(120),
  phone,
  email,
  address: optionalText(400),
  gstin: optionalText(15).transform((v) => (v ? v.toUpperCase() : null)),
  pan,
  creditDays: z.number().int("Whole days").min(0).max(365, "At most 365 days").default(30),
  notes: optionalText(400),
  active: z.boolean().default(true),
});

const toDTO = (c: typeof clients.$inferSelect): ClientDTO => ({
  id: c.id,
  name: c.name,
  contactPerson: c.contactPerson,
  phone: c.phone,
  email: c.email,
  address: c.address,
  gstin: c.gstin,
  pan: c.pan,
  creditDays: c.creditDays,
  notes: c.notes,
  active: c.active,
  updatedBy: c.updatedBy,
  updatedAt: c.updatedAt.toISOString(),
});

export async function listClients(orgId: number): Promise<ClientDTO[]> {
  const db = await getDb();
  return (await db.select().from(clients).where(eq(clients.orgId, orgId)).orderBy(asc(clients.name))).map(toDTO);
}

function duplicate(e: unknown): never {
  const msg = String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message ?? e);
  if (/unique|duplicate/i.test(msg)) throw new ApiError(409, "duplicate", "A client with this name already exists");
  throw e;
}

export async function createClient(me: Who, input: z.infer<typeof ClientInput>): Promise<ClientDTO> {
  const db = await getDb();
  try {
    const [row] = await db.insert(clients).values({ ...input, orgId: me.orgId, createdBy: me.username, updatedBy: me.username }).returning();
    return toDTO(row);
  } catch (e) {
    duplicate(e);
  }
}

export async function updateClient(me: Who, id: number, input: z.infer<typeof ClientInput>): Promise<ClientDTO> {
  const db = await getDb();
  try {
    const [row] = await db
      .update(clients)
      .set({ ...input, updatedBy: me.username, updatedAt: sql`now()` })
      .where(and(eq(clients.id, id), eq(clients.orgId, me.orgId)))
      .returning();
    if (!row) throw new ApiError(404, "not_found", "Client not found");
    return toDTO(row);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    duplicate(e);
  }
}
