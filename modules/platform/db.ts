import "server-only";
import path from "node:path";
import { mkdirSync, statSync } from "node:fs";
import type { SQL } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/**
 * Database connection (the only place that knows how we connect).
 *  - DATABASE_URL set   → real Postgres (Supabase, RDS, local) via postgres-js.
 *  - DATABASE_URL unset → embedded Postgres (PGlite) in ./.data/db — zero install for development.
 * Migrations run on first use (and, in development, again when a new migration file appears).
 * Seeding is not done here: each module seeds its own data through onboarding (see instrumentation.ts).
 */
export type Db = PgDatabase<PgQueryResultHKT>;
/** A transaction handle. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
/** Anything queries can run on: the database or an open transaction. */
export type Executor = Db | Tx;

const MIGRATIONS = path.join(process.cwd(), "db", "migrations");
export const DATA_DIR = path.join(process.cwd(), ".data");

type Conn = { db: Db; migrate: () => Promise<void>; journalMtime: number; upgrading?: Promise<void> };

const journalMtime = () => {
  try {
    return statSync(path.join(MIGRATIONS, "meta", "_journal.json")).mtimeMs;
  } catch {
    return 0;
  }
};

async function connect(): Promise<Conn> {
  // `next build` must never open the database (a running dev server may hold the embedded one)
  if (process.env.NEXT_PHASE === "phase-production-build") throw new Error("The database is not available during the build");
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    const db = drizzle(postgres(url, { max: Number(process.env.DATABASE_POOL ?? 10) }));
    const run = () => migrate(db, { migrationsFolder: MIGRATIONS });
    await run();
    return { db: db as unknown as Db, migrate: run, journalMtime: journalMtime() };
  }
  // hosts wipe the server's disk on every deploy: production must use a real database, unless told
  // otherwise on purpose (a single machine with a kept disk)
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_EMBEDDED_DB !== "true")
    throw new Error("DATABASE_URL is not set. Production needs a real Postgres (set ALLOW_EMBEDDED_DB=true only on a machine whose disk is kept).");
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dataDir = process.env.PGLITE_DIR ?? path.join(DATA_DIR, "db");
  if (dataDir !== "memory://") mkdirSync(dataDir, { recursive: true });
  const db = drizzle(new PGlite(dataDir));
  const run = () => migrate(db, { migrationsFolder: MIGRATIONS });
  await run();
  return { db: db as unknown as Db, migrate: run, journalMtime: journalMtime() };
}

// One connection (pool) per server process, kept across development hot reloads: two embedded
// databases on the same folder in one process would corrupt it. (Key kept stable on purpose.)
const g = globalThis as unknown as { __tpDbV2?: Promise<Conn> };

export async function getDb(): Promise<Db> {
  g.__tpDbV2 ??= connect().catch((e) => {
    g.__tpDbV2 = undefined; // let the next request retry
    throw e;
  });
  const conn = await g.__tpDbV2;
  if (process.env.NODE_ENV !== "production") {
    // a migration was added while the dev server was running → apply it once (single-flight)
    const m = journalMtime();
    if (m !== conn.journalMtime) {
      conn.journalMtime = m;
      conn.upgrading = conn.migrate();
    }
    if (conn.upgrading) await conn.upgrading;
  }
  return conn.db;
}

/**
 * Rows of a raw SQL query, on any driver (postgres-js returns an array; PGlite an object with
 * `rows`). Always build queries with drizzle's `sql` tag so values are bound parameters.
 */
export async function queryRows<T = Record<string, unknown>>(db: Executor, query: SQL): Promise<T[]> {
  const res = (await db.execute(query)) as unknown as T[] | { rows: T[] };
  return Array.isArray(res) ? res : res.rows;
}
