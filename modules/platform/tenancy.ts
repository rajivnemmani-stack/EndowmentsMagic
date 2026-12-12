import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Executor } from "./db";
import { ApiError } from "./errors";
import { organizations, tenants } from "./schema";
import type { OrgDTO, OrgLabels, OrgSettings, OrgType, TenantDTO } from "./types";
import { imageUrl, optionalText, requiredText } from "./validation";

/** Tenancy: every record belongs to one entity (organization); this is its settings record. */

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
    settings: o.settings ?? {},
    tenantId: o.tenantId,
  };
}

/** Who is acting, and in which entity (organization). Every query is scoped to `orgId`. */
export interface Who {
  orgId: number;
  username: string;
}

/** An entity (organization) by id. */
export async function getOrg(orgId: number): Promise<OrgDTO> {
  const db = await getDb();
  const [row] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
  if (!row) throw new ApiError(404, "no_org", "Entity not found");
  return toOrgDTO(row);
}

export const OrgInput = z.object({
  name: requiredText(120),
  nameLocal: optionalText(120),
  orgType: z.enum(["temple", "retail", "restaurant", "manufacturing", "other"]),
  localLanguage: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}$/)
    .nullish()
    .transform((v) => v || null),
  logoUrl: imageUrl,
  bannerUrl: imageUrl,
  brandColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullish()
    .transform((v) => v || null),
  labels: z.record(z.string(), z.record(z.string(), z.string().max(80))).default({}),
});

export async function updateOrg(me: Who, input: z.infer<typeof OrgInput>): Promise<OrgDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  await db.transaction(async (tx) => {
    await tx
      .update(organizations)
      .set({ ...input, updatedBy: me.username, updatedAt: sql`now()` })
      .where(eq(organizations.id, org.id));
    // a business with a single entity (a shop) has one name: the business list and switcher follow it
    const [{ tenantId }] = await tx.select({ tenantId: organizations.tenantId }).from(organizations).where(eq(organizations.id, org.id));
    const siblings = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.tenantId, tenantId));
    if (siblings.length === 1 && input.name) await tx.update(tenants).set({ name: input.name, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(tenants.id, tenantId));
  });
  return getOrg(me.orgId);
}

/** A new entity record (its masters, roles and books are set up by onboarding). */
export async function createOrganization(
  db: Executor,
  o: { tenantId: number; name: string; nameLocal?: string | null; orgType: OrgType; localLanguage?: string | null; logoUrl?: string | null; labels?: OrgLabels; createdBy?: string },
) {
  const [org] = await db
    .insert(organizations)
    .values({
      tenantId: o.tenantId,
      name: o.name,
      nameLocal: o.nameLocal ?? null,
      orgType: o.orgType,
      localLanguage: o.localLanguage ?? null,
      logoUrl: o.logoUrl ?? null,
      labels: o.labels ?? {},
      createdBy: o.createdBy ?? "system",
      updatedBy: o.createdBy ?? "system",
    })
    .returning();
  return org;
}

/** All entities (for start-up checks). */
export async function allOrganizations(db: Executor) {
  return db.select().from(organizations);
}

/** Change behaviour settings (merged into what is there). */
export async function updateOrgSettings(me: Who, patch: OrgSettings): Promise<OrgDTO> {
  const db = await getDb();
  const org = await getOrg(me.orgId);
  const next: OrgSettings = { ...org.settings, ...patch, reminders: { ...org.settings.reminders, ...patch.reminders } };
  await db.update(organizations).set({ settings: next, updatedBy: me.username, updatedAt: sql`now()` }).where(eq(organizations.id, org.id));
  return getOrg(me.orgId);
}

// ---------------- businesses (tenants) ----------------

function toTenantDTO(t: typeof tenants.$inferSelect): TenantDTO {
  return { id: t.id, name: t.name, plan: t.plan, modules: t.modules ?? [], status: t.status, createdAt: t.createdAt.toISOString(), createdBy: t.createdBy };
}

/** A new business. Its modules come from its plan (decided by the caller). */
export async function createTenant(db: Executor, t: { name: string; plan: string; modules: string[]; createdBy?: string }): Promise<TenantDTO> {
  const [row] = await db
    .insert(tenants)
    .values({ name: t.name, plan: t.plan, modules: t.modules, createdBy: t.createdBy ?? "system", updatedBy: t.createdBy ?? "system" })
    .returning();
  return toTenantDTO(row);
}

export async function getTenant(db: Executor, id: number): Promise<TenantDTO> {
  const [row] = await db.select().from(tenants).where(eq(tenants.id, id));
  if (!row) throw new ApiError(404, "no_tenant", "Business not found");
  return toTenantDTO(row);
}

/** The business an entity belongs to. */
export async function tenantOfOrg(db: Executor, orgId: number): Promise<TenantDTO> {
  const [row] = await db.select({ t: tenants }).from(organizations).innerJoin(tenants, eq(tenants.id, organizations.tenantId)).where(eq(organizations.id, orgId));
  if (!row) throw new ApiError(404, "no_org", "Entity not found");
  return toTenantDTO(row.t);
}

/** Every business with its entities (platform console). */
export async function listTenants(db: Executor): Promise<(TenantDTO & { entities: { id: number; name: string; orgType: OrgType }[] })[]> {
  const [ts, orgs] = await Promise.all([db.select().from(tenants).orderBy(tenants.id), db.select().from(organizations).orderBy(organizations.id)]);
  return ts.map((t) => ({ ...toTenantDTO(t), entities: orgs.filter((o) => o.tenantId === t.id).map((o) => ({ id: o.id, name: o.name, orgType: o.orgType })) }));
}

export async function updateTenant(db: Executor, id: number, patch: { name?: string; plan?: string; modules?: string[]; status?: "active" | "suspended" }, by: string): Promise<TenantDTO> {
  await getTenant(db, id);
  await db.update(tenants).set({ ...patch, updatedBy: by, updatedAt: sql`now()` }).where(eq(tenants.id, id));
  return getTenant(db, id);
}
