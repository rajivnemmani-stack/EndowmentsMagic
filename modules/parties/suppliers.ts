import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ApiError, email, getDb, optionalText, phone, type Who } from "@/modules/platform";
import { suppliers } from "./schema";
import type { SupplierDTO } from "./types";

export const SupplierInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  contactPerson: optionalText(120),
  /** digits, spaces, + and - ; stored as typed */
  phone,
  email,
  address: optionalText(400),
  gstin: optionalText(15).transform((v) => (v ? v.toUpperCase() : null)),
  notes: optionalText(400),
  active: z.boolean().default(true),
});

const toDTO = (s: typeof suppliers.$inferSelect): SupplierDTO => ({
  id: s.id,
  name: s.name,
  contactPerson: s.contactPerson,
  phone: s.phone,
  email: s.email,
  address: s.address,
  gstin: s.gstin,
  notes: s.notes,
  active: s.active,
  updatedBy: s.updatedBy,
  updatedAt: s.updatedAt.toISOString(),
});

export async function listSuppliers(orgId: number): Promise<SupplierDTO[]> {
  const db = await getDb();
  return (await db.select().from(suppliers).where(eq(suppliers.orgId, orgId)).orderBy(asc(suppliers.name))).map(toDTO);
}

function duplicate(e: unknown): never {
  const msg = String((e as { cause?: { message?: string } })?.cause?.message ?? (e as Error)?.message ?? e);
  if (/unique|duplicate/i.test(msg)) throw new ApiError(409, "duplicate", "A supplier with this name already exists");
  throw e;
}

export async function createSupplier(me: Who, input: z.infer<typeof SupplierInput>): Promise<SupplierDTO> {
  const db = await getDb();
  try {
    const [row] = await db.insert(suppliers).values({ ...input, orgId: me.orgId, createdBy: me.username, updatedBy: me.username }).returning();
    return toDTO(row);
  } catch (e) {
    duplicate(e);
  }
}

export async function updateSupplier(me: Who, id: number, input: z.infer<typeof SupplierInput>): Promise<SupplierDTO> {
  const db = await getDb();
  try {
    const [row] = await db
      .update(suppliers)
      .set({ ...input, updatedBy: me.username, updatedAt: sql`now()` })
      .where(and(eq(suppliers.id, id), eq(suppliers.orgId, me.orgId)))
      .returning();
    if (!row) throw new ApiError(404, "not_found", "Supplier not found");
    return toDTO(row);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    duplicate(e);
  }
}
