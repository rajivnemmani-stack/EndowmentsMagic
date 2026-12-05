import "server-only";
import { seedRecipes } from "@/modules/bom";
import { ORG_PRESETS, seedCatalogPreset, seedItems, setUsualVendor } from "@/modules/catalog";
import { ensureChart } from "@/modules/finance";
import { createFirstAdmin, ensureSystemRoles, seedTestUsers } from "@/modules/identity";
import { seedSuppliers } from "@/modules/parties";
import { seedPrices } from "@/modules/pricing";
import { allOrganizations, createOrganization, type Executor, getDb } from "@/modules/platform";
import type { OrgLabels, OrgType } from "@/modules/platform/client";
import { DEMO_BOMS, DEMO_ITEMS, DEMO_ORG, DEMO_PACKING, DEMO_RAW_MATERIALS, DEMO_SALE_PRICES, DEMO_VENDORS } from "./demo-data";

/**
 * Start-up (called once from instrumentation.ts, before the first request):
 *  - an empty database gets the demo temple in development, or (production) one entity and its
 *    administrator from BOOTSTRAP_ENTITY_NAME / BOOTSTRAP_ADMIN_PASSWORD — never default passwords
 *  - every entity gets the defaults added in later releases (roles, accounts) — idempotent
 */
export async function bootstrap(): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const orgs = await allOrganizations(tx);
    // demo data: development, or a training / staging server that asks for it (BOOTSTRAP_DEMO=true)
    const demo = process.env.NODE_ENV !== "production" || process.env.BOOTSTRAP_DEMO === "true";
    if (!orgs.length) await (demo ? provisionDemo(tx) : provisionFirstEntity(tx));
    for (const org of await allOrganizations(tx)) await ensureDefaults(tx, org.id);
  });
}

/** Defaults every entity must have. */
async function ensureDefaults(db: Executor, orgId: number) {
  await ensureSystemRoles(db, orgId);
  await ensureChart(db, orgId);
}

/** A new entity with its business type's starter setup, roles and chart of accounts. */
export async function provisionEntity(
  db: Executor,
  o: { name: string; nameLocal?: string | null; orgType: OrgType; localLanguage?: string | null; logoUrl?: string | null; labels?: OrgLabels; createdBy?: string },
) {
  const title = ORG_PRESETS[o.orgType].appTitle;
  const org = await createOrganization(db, { ...o, labels: o.labels ?? (title ? { appTitle: { en: title } } : {}) });
  await seedCatalogPreset(db, org.id, o.orgType);
  await ensureDefaults(db, org.id);
  return org;
}

/** The demo temple: products, materials, recipes, vendors, prices and test logins. */
async function provisionDemo(db: Executor) {
  const org = await provisionEntity(db, DEMO_ORG);
  await seedItems(db, org.id, "finished_good", DEMO_ITEMS);
  await seedItems(db, org.id, "raw_material", DEMO_RAW_MATERIALS);
  await seedItems(db, org.id, "packing_material", DEMO_PACKING);
  await seedRecipes(db, org.id, DEMO_BOMS);
  const vendors = await seedSuppliers(db, org.id, DEMO_VENDORS);
  for (const v of DEMO_VENDORS) {
    const id = vendors.get(v.name);
    if (id) for (const [item, price] of Object.entries(v.supplies)) await setUsualVendor(db, org.id, item, id, price);
  }
  await seedPrices(db, org.id, DEMO_SALE_PRICES, "2026-04-01");
  await seedTestUsers(db, org.id);
}

/** Production first run: one entity and its administrator (password from the environment, changed at first sign-in). */
async function provisionFirstEntity(db: Executor) {
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!password) throw new Error("Empty database: set BOOTSTRAP_ADMIN_PASSWORD (and optionally BOOTSTRAP_ENTITY_NAME, BOOTSTRAP_ORG_TYPE) for the first start");
  const orgType = (process.env.BOOTSTRAP_ORG_TYPE ?? "temple") as OrgType;
  if (!(orgType in ORG_PRESETS)) throw new Error(`BOOTSTRAP_ORG_TYPE must be one of ${Object.keys(ORG_PRESETS).join(", ")}`);
  const org = await provisionEntity(db, { name: process.env.BOOTSTRAP_ENTITY_NAME ?? "My Temple", orgType });
  await createFirstAdmin(db, org.id, "admin", password);
}
