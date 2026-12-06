import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { type Actor, ALL_MODULE_KEYS, ALWAYS_ON, createAccount, moduleAccess, OwnerInput, peopleByEntity, PLANS, sendInvite } from "@/modules/identity";
import { ApiError, getDb, getTenant, listTenants, optionalText, requiredText, updateTenant } from "@/modules/platform";
import type { TenantDTO } from "@/modules/platform/client";
import { tenants } from "@/modules/platform/schema";
import { provisionEntity, provisionTenant } from "./bootstrap";
import type { BusinessDTO } from "./types";

/**
 * The platform console's work: a new business (tenant) with its first entity and owner, its
 * modules switched on or off, suspended or reactivated. Only platform operators get here (the
 * routes are wrapped in operatorOnly).
 */

export const BusinessInput = z.object({
  name: requiredText(120, "Business name is required"),
  nameLocal: optionalText(120),
  plan: z.enum(Object.keys(PLANS) as [string, ...string[]]),
  orgType: z.enum(["temple", "retail", "restaurant", "manufacturing", "other"]),
  localLanguage: z.string().trim().regex(/^[a-z]{2,3}$/).nullish().transform((v) => v || null),
  owner: OwnerInput,
});


/** Every business, with its entities, owners and head count. */
export async function listBusinesses(): Promise<BusinessDTO[]> {
  const db = await getDb();
  const all = await listTenants(db);
  const people = await peopleByEntity(all.flatMap((t) => t.entities.map((e) => e.id)));
  return all.map((t) => {
    const owners = new Map<string, BusinessDTO["owners"][number]>();
    for (const e of t.entities) for (const o of people.get(e.id)?.owners ?? []) owners.set(o.username, o);
    return { ...t, entities: t.entities.map((e) => ({ ...e, people: people.get(e.id)?.people ?? 0 })), owners: [...owners.values()] };
  });
}

/** A new business on a plan, its first entity (with the business type's starter setup) and its owner. All or nothing. */
export async function createBusiness(me: Actor, input: z.infer<typeof BusinessInput>, origin: string): Promise<{ tenantId: number; entityId: number }> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [dup] = await tx.select({ id: tenants.id }).from(tenants).where(sql`lower(${tenants.name}) = lower(${input.name})`);
    if (dup) throw new ApiError(409, "duplicate", "A business with this name already exists");
    const tenant = await provisionTenant(tx, { name: input.name, plan: input.plan, createdBy: me.username });
    const org = await provisionEntity(tx, { tenantId: tenant.id, name: input.name, nameLocal: input.nameLocal, orgType: input.orgType, localLanguage: input.localLanguage, createdBy: me.username });
    const ownerId = await createAccount(tx, org.id, "admin", input.owner, me.username);
    if (input.owner.access === "invite") await sendInvite(tx, ownerId, origin, input.name, me.username);
    return { tenantId: tenant.id, entityId: org.id };
  });
}

export const BusinessPatch = z.object({
  /** the full set of switched-on modules (Users and settings is always added) */
  modules: z.array(z.string()).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});

/** Switch modules on or off, or suspend / reactivate. */
export async function updateBusiness(me: Actor, id: number, patch: z.infer<typeof BusinessPatch>): Promise<TenantDTO> {
  const db = await getDb();
  const t = await getTenant(db, id);
  let modules: string[] | undefined;
  if (patch.modules) {
    const unknown = patch.modules.filter((m) => !ALL_MODULE_KEYS.includes(m));
    if (unknown.length) throw new ApiError(400, "bad_module", `Unknown module: ${unknown.join(", ")}`);
    for (const m of patch.modules) {
      const access = moduleAccess(t.plan, m);
      if (!access.allowed && !t.modules.includes(m)) throw new ApiError(402, "not_in_plan", access.reason ?? "This module is not part of the plan");
    }
    modules = ALL_MODULE_KEYS.filter((k) => patch.modules!.includes(k) || ALWAYS_ON.includes(k));
  }
  return updateTenant(db, id, { modules, status: patch.status }, me.username);
}
