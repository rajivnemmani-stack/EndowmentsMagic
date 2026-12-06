import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, email, type Executor, getDb, optionalText, pan, phone, type Who } from "@/modules/platform";
import { phoneKey } from "@/modules/platform/client";
import { clientGroups, clients } from "./schema";
import type { ClientDTO, ClientGroupDTO } from "./types";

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
  groupId: z.number().int().positive().nullish().transform((v) => v ?? null),
  isReseller: z.boolean().default(false),
  whatsappOptIn: z.boolean().default(false),
  remindersOff: z.boolean().default(false),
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
  groupId: c.groupId,
  isReseller: c.isReseller,
  whatsappOptIn: c.whatsappOptIn,
  remindersOff: c.remindersOff,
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

async function checkGroup(db: Executor, orgId: number, groupId: number | null) {
  if (groupId === null) return;
  const [g] = await db.select({ id: clientGroups.id }).from(clientGroups).where(and(eq(clientGroups.id, groupId), eq(clientGroups.orgId, orgId)));
  if (!g) throw new ApiError(422, "bad_group", "Customer group not found");
}

export async function createClient(me: Who, input: z.infer<typeof ClientInput>, db: Executor | null = null): Promise<ClientDTO> {
  db ??= await getDb();
  await checkGroup(db, me.orgId, input.groupId);
  try {
    const [row] = await db.insert(clients).values({ ...input, orgId: me.orgId, createdBy: me.username, updatedBy: me.username }).returning();
    return toDTO(row);
  } catch (e) {
    duplicate(e);
  }
}

export async function updateClient(me: Who, id: number, input: z.infer<typeof ClientInput>): Promise<ClientDTO> {
  const db = await getDb();
  await checkGroup(db, me.orgId, input.groupId);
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

/** Clients by id (any state), for other modules' screens and messages. */
export async function clientsById(db: Executor, orgId: number, ids: number[]): Promise<Map<number, ClientDTO>> {
  if (!ids.length) return new Map();
  const rows = await db.select().from(clients).where(and(eq(clients.orgId, orgId), inArray(clients.id, [...new Set(ids)])));
  return new Map(rows.map((r) => [r.id, toDTO(r)]));
}

/** The active client with this phone number (last 10 digits), if exactly one has it. */
export async function findClientByPhone(db: Executor, orgId: number, phone: string): Promise<ClientDTO | null> {
  const key = phoneKey(phone);
  if (!key) return null;
  const rows = (await db.select().from(clients).where(and(eq(clients.orgId, orgId), eq(clients.active, true)))).filter((c) => phoneKey(c.phone) === key);
  return rows.length === 1 ? toDTO(rows[0]) : null;
}

/** The customer said STOP / START on WhatsApp. */
export async function setClientMessaging(db: Executor, orgId: number, id: number, patch: { remindersOff?: boolean; whatsappOptIn?: boolean }): Promise<void> {
  await db.update(clients).set({ ...patch, updatedBy: "whatsapp", updatedAt: sql`now()` }).where(and(eq(clients.orgId, orgId), eq(clients.id, id)));
}

// ---------------- customer groups ----------------

export const ClientGroupInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  nameLocal: optionalText(80),
  notes: optionalText(300),
  active: z.boolean().default(true),
});

const groupDTO = (g: typeof clientGroups.$inferSelect): ClientGroupDTO => ({
  id: g.id,
  name: g.name,
  nameLocal: g.nameLocal,
  notes: g.notes,
  active: g.active,
  updatedBy: g.updatedBy,
  updatedAt: g.updatedAt.toISOString(),
});

export async function listClientGroups(orgId: number, db: Executor | null = null): Promise<ClientGroupDTO[]> {
  db ??= await getDb();
  return (await db.select().from(clientGroups).where(eq(clientGroups.orgId, orgId)).orderBy(asc(clientGroups.name))).map(groupDTO);
}

export async function saveClientGroup(me: Who, id: number | null, input: z.infer<typeof ClientGroupInput>, db: Executor | null = null): Promise<ClientGroupDTO> {
  db ??= await getDb();
  try {
    const [row] = id
      ? await db
          .update(clientGroups)
          .set({ ...input, updatedBy: me.username, updatedAt: sql`now()` })
          .where(and(eq(clientGroups.id, id), eq(clientGroups.orgId, me.orgId)))
          .returning()
      : await db.insert(clientGroups).values({ ...input, orgId: me.orgId, createdBy: me.username, updatedBy: me.username }).returning();
    if (!row) throw new ApiError(404, "not_found", "Customer group not found");
    return groupDTO(row);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const msg = String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message ?? e);
    if (/unique|duplicate/i.test(msg)) throw new ApiError(409, "duplicate", "A group with this name already exists");
    throw e;
  }
}
