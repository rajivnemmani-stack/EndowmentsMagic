import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { copyRecipes } from "@/modules/bom";
import { copyCatalog } from "@/modules/catalog";
import { grantRole, type Actor } from "@/modules/identity";
import { copySuppliers } from "@/modules/parties";
import { copyPrices } from "@/modules/pricing";
import { ApiError, getDb, optionalText, requiredText } from "@/modules/platform";
import { organizations } from "@/modules/platform/schema";
import { provisionEntity } from "./bootstrap";

/**
 * Entities = organizations (one temple, one unit…). Each has its own masters, stock, sales,
 * purchases, books and roles — nothing is shared. A person works in several via user access.
 */
export const EntityInput = z.object({
  name: requiredText(120, "Name is required"),
  nameLocal: optionalText(120),
  orgType: z.enum(["temple", "retail", "restaurant", "manufacturing", "other"]).default("temple"),
  localLanguage: z.string().trim().regex(/^[a-z]{2,3}$/).nullish().transform((v) => v || null),
  /** start with a copy of the active entity's items, recipes, prices and vendors (same business) */
  copyFromActive: z.boolean().default(false),
});

/** Create an entity, make its creator the administrator, optionally copy the active entity's setup. All or nothing. */
export async function createEntity(a: Actor, input: z.infer<typeof EntityInput>): Promise<{ id: number }> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [dup] = await tx.select({ id: organizations.id }).from(organizations).where(sql`lower(${organizations.name}) = lower(${input.name})`);
    if (dup) throw new ApiError(409, "duplicate", "An entity with this name already exists");
    // a new entity belongs to the business the creator is working in
    const org = await provisionEntity(tx, { tenantId: a.tenant.id, name: input.name, nameLocal: input.nameLocal, orgType: input.orgType, localLanguage: input.localLanguage, createdBy: a.username });
    await grantRole(tx, a.id, org.id, "admin");
    if (input.copyFromActive) {
      const suppliers = await copySuppliers(tx, a.orgId, org.id, a.username);
      const itemMap = await copyCatalog(tx, a.orgId, org.id, a.username, suppliers);
      // one transaction = one connection: statements run in order (parallelism is for independent reads)
      await copyPrices(tx, a.orgId, org.id, a.username, itemMap);
      await copyRecipes(tx, a.orgId, org.id, a.username, itemMap);
    }
    return { id: org.id };
  });
}
