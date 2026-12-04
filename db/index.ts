import "server-only";
import path from "node:path";
import { mkdirSync } from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { and, eq, isNull } from "drizzle-orm";
import { hashPassword } from "@/lib/password";
import { ALL_PERMISSIONS, SEED_USERS, SYSTEM_ROLES } from "@/lib/permissions";
import * as schema from "./schema";
import { DEMO_BOMS, DEMO_ITEMS, DEMO_ORG, DEMO_PACKING, DEMO_RAW_MATERIALS, ORG_PRESETS, type ItemSeed, type OrgType } from "./seed-data";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const MIGRATIONS = path.join(process.cwd(), "db", "migrations");
export const DATA_DIR = path.join(process.cwd(), ".data");

/**
 * DATABASE_URL set   → real Postgres (Supabase, RDS, local) via postgres-js.
 * DATABASE_URL unset → embedded Postgres (PGlite) stored in ./.data/db — zero install for dev.
 * Migrations run automatically on first use; an empty DB gets a demo organization + items.
 */
async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const db = drizzle(postgres(url, { max: 5 }), { schema });
    await migrate(db, { migrationsFolder: MIGRATIONS });
    await seedIfEmpty(db as unknown as Db);
    return db as unknown as Db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  // "db" (not the earlier "pglite" folder): schema v2 = organizations/units, started fresh pre-production
  const dataDir = process.env.PGLITE_DIR ?? path.join(DATA_DIR, "db");
  if (dataDir !== "memory://") mkdirSync(dataDir, { recursive: true });
  const db = drizzle(new PGlite(dataDir), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  await seedIfEmpty(db as unknown as Db);
  return db as unknown as Db;
}

async function seedIfEmpty(db: Db) {
  const existing = await db.select({ id: schema.organizations.id }).from(schema.organizations).limit(1);
  if (!existing.length) {
    const org = await createOrganization(db, DEMO_ORG);
    await insertItems(db, org.id, "finished_good", DEMO_ITEMS); // raw materials come from ensureOrgDefaults
  }
  // upgrades for databases created before a feature existed — each step only fills what is missing
  for (const org of await db.select().from(schema.organizations)) await ensureOrgDefaults(db, org);
}

async function insertItems(db: Db, orgId: number, itemType: schema.Item["itemType"], seeds: ItemSeed[]) {
  const unitRows = await db.select().from(schema.units).where(eq(schema.units.orgId, orgId));
  const catRows = await db
    .select()
    .from(schema.itemCategories)
    .where(and(eq(schema.itemCategories.orgId, orgId), eq(schema.itemCategories.itemType, itemType)));
  const storeRows = await db.select().from(schema.storageLocations).where(eq(schema.storageLocations.orgId, orgId));
  await db.insert(schema.items).values(
    seeds.map((it, i) => ({
      orgId,
      itemType,
      name: it.name,
      nameLocal: it.nameLocal,
      unitId: unitRows.find((u) => u.code === it.unit)!.id,
      categoryId: catRows.find((c) => c.name === it.category)?.id ?? null,
      shelfLifeDays: it.shelfLifeDays,
      storageId: storeRows.find((st) => st.code === it.storage)?.id ?? null,
      sortOrder: i,
    })),
  );
}

async function ensureOrgDefaults(db: Db, org: schema.Organization) {
  const preset = ORG_PRESETS[org.orgType];
  const isDemo = org.name === DEMO_ORG.name;

  const stores = await db.select({ id: schema.storageLocations.id }).from(schema.storageLocations).where(eq(schema.storageLocations.orgId, org.id)).limit(1);
  if (!stores.length) {
    await db.insert(schema.storageLocations).values(preset.storages.map((st) => ({ ...st, nameLocal: st.nameLocal ?? null, orgId: org.id })));
    if (isDemo) {
      // demo finished goods created before shelf life/storage existed
      const storeRows = await db.select().from(schema.storageLocations).where(eq(schema.storageLocations.orgId, org.id));
      for (const it of DEMO_ITEMS)
        await db
          .update(schema.items)
          .set({ shelfLifeDays: it.shelfLifeDays, storageId: storeRows.find((st) => st.code === it.storage)?.id ?? null })
          .where(and(eq(schema.items.orgId, org.id), eq(schema.items.name, it.name), isNull(schema.items.shelfLifeDays)));
    }
  }

  const rawCats = await db
    .select({ id: schema.itemCategories.id })
    .from(schema.itemCategories)
    .where(and(eq(schema.itemCategories.orgId, org.id), eq(schema.itemCategories.itemType, "raw_material")))
    .limit(1);
  if (!rawCats.length) {
    await db
      .insert(schema.itemCategories)
      .values(preset.rawCategories.map((name, i) => ({ orgId: org.id, itemType: "raw_material" as const, name, sortOrder: i })));
    const anyRaw = await db
      .select({ id: schema.items.id })
      .from(schema.items)
      .where(and(eq(schema.items.orgId, org.id), eq(schema.items.itemType, "raw_material")))
      .limit(1);
    if (isDemo && !anyRaw.length) await insertItems(db, org.id, "raw_material", DEMO_RAW_MATERIALS);
  }

  const packCats = await db
    .select({ id: schema.itemCategories.id })
    .from(schema.itemCategories)
    .where(and(eq(schema.itemCategories.orgId, org.id), eq(schema.itemCategories.itemType, "packing_material")))
    .limit(1);
  if (!packCats.length) {
    await db
      .insert(schema.itemCategories)
      .values(preset.packingCategories.map((name, i) => ({ orgId: org.id, itemType: "packing_material" as const, name, sortOrder: i })));
    if (isDemo) {
      await insertItems(db, org.id, "packing_material", DEMO_PACKING);
      await seedDemoBoms(db, org.id);
    }
  }

  const roleRows = await db.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.orgId, org.id)).limit(1);
  if (!roleRows.length) {
    const created = await db
      .insert(schema.roles)
      .values(SYSTEM_ROLES.map((r) => ({ ...r, orgId: org.id, isSystem: true })))
      .returning();
    for (const u of SEED_USERS) {
      await db.insert(schema.users).values({
        orgId: org.id,
        username: u.username,
        displayName: u.displayName,
        roleId: created.find((r) => r.code === u.role)!.id,
        passwordHash: await hashPassword(u.password),
        createdBy: "system",
      });
    }
  }
  // the built-in Administrator always holds every permission, including ones added in later releases
  await db
    .update(schema.roles)
    .set({ permissions: ALL_PERMISSIONS })
    .where(and(eq(schema.roles.orgId, org.id), eq(schema.roles.code, "admin")));
}

async function seedDemoBoms(db: Db, orgId: number) {
  const all = await db.select().from(schema.items).where(eq(schema.items.orgId, orgId));
  const byName = (n: string, types: string[]) => all.find((i) => i.name === n && types.includes(i.itemType));
  for (const b of DEMO_BOMS) {
    const product = byName(b.product, ["finished_good"]);
    if (!product) continue;
    const [bom] = await db
      .insert(schema.boms)
      .values({ orgId, itemId: product.id, version: 1, status: "active", outputQty: String(b.outputQty), createdBy: "system", activatedBy: "system", activatedAt: new Date() })
      .returning();
    const lines = b.lines
      .map((l, i) => ({ l, i, c: byName(l.component, ["raw_material", "packing_material"]) }))
      .filter((x) => x.c);
    await db.insert(schema.bomLines).values(
      lines.map(({ l, i, c }) => ({ bomId: bom.id, componentId: c!.id, qty: String(l.qty), wastagePct: String(l.wastagePct ?? 0), position: i })),
    );
  }
}

/** New tenant with its business type's starter units, categories and storage locations. */
export async function createOrganization(
  db: Db,
  o: { name: string; nameLocal?: string | null; orgType: OrgType; localLanguage?: string | null; logoUrl?: string | null; labels?: schema.OrgLabels },
) {
  const preset = ORG_PRESETS[o.orgType];
  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: o.name,
      nameLocal: o.nameLocal ?? null,
      orgType: o.orgType,
      localLanguage: o.localLanguage ?? null,
      logoUrl: o.logoUrl ?? null,
      labels: o.labels ?? (preset.appTitle ? { appTitle: { en: preset.appTitle } } : {}),
    })
    .returning();
  await db.insert(schema.units).values(preset.units.map((u) => ({ ...u, nameLocal: u.nameLocal ?? null, orgId: org.id })));
  await db.insert(schema.itemCategories).values(preset.categories.map((name, i) => ({ orgId: org.id, name, sortOrder: i })));
  await ensureOrgDefaults(db, org); // storages, raw-material categories, roles, test users
  return org;
}

// One connection per server process (survives dev hot-reloads).
// (key is versioned so a hot-reload after a schema change opens the new database)
const g = globalThis as unknown as { __tpDbV2?: Promise<Db> };
export function getDb(): Promise<Db> {
  if (!g.__tpDbV2) {
    g.__tpDbV2 = connect().catch((e) => {
      g.__tpDbV2 = undefined;
      throw e;
    });
  }
  return g.__tpDbV2;
}
