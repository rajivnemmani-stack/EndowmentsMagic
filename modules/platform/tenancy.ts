import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, type Executor } from "./db";
import { ApiError } from "./errors";
import { organizations } from "./schema";
import type { OrgDTO, OrgLabels, OrgType } from "./types";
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
  await db
    .update(organizations)
    .set({ ...input, updatedBy: me.username, updatedAt: sql`now()` })
    .where(eq(organizations.id, org.id));
  return getOrg(me.orgId);
}

/** A new entity record (its masters, roles and books are set up by onboarding). */
export async function createOrganization(
  db: Executor,
  o: { name: string; nameLocal?: string | null; orgType: OrgType; localLanguage?: string | null; logoUrl?: string | null; labels?: OrgLabels; createdBy?: string },
) {
  const [org] = await db
    .insert(organizations)
    .values({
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
