# Architecture: modules and their boundaries

The app is a **modular monolith**: one deployable Next.js app split into business modules under
`modules/`, each owning its tables, rules and screens. Boundaries are enforced by
`tests/unit/architecture.test.ts`, which runs with `npm test`, so a wrong import fails the build.

## Module map (lower modules never depend on higher ones)

| Module | Owns | May use |
| --- | --- | --- |
| `platform` | Kernel: DB connection, tenancy (organizations), document numbers, exactly-once keys, validation, errors, HTTP helpers, uploads, rate limit, i18n, offline outbox, domain-event **contract** | — |
| `identity` | Users, roles, permissions, sessions, sign-in, route guard | platform |
| `parties` | Vendors | platform, identity |
| `catalog` | Items, units, categories, storage places, presets, item-name matching | platform, identity, parties |
| `pricing` | Selling prices with effective dates | platform, identity, catalog |
| `bom` | Recipes (versioned), material maths | platform, identity, catalog |
| `capture` | Printed forms, photo reading (browser), AI fallback | platform, catalog |
| `finance` | Chart of accounts, vouchers, period lock, statements, **posting rules** | platform, identity, parties |
| `events` | The event bus (which modules listen) | platform, finance |
| `inventory` | Batches (with cost and expiry), stock ledger, FEFO, production | platform, identity, catalog, bom, events |
| `planning` | Monthly projections | platform, identity, catalog, pricing, capture |
| `sales` | Daily sales sheets | platform, identity, catalog, pricing, inventory, events, capture |
| `procurement` | Buying plan, purchase orders, material receipts, donors | platform, identity, catalog, parties, bom, planning, inventory, events, capture |
| `shell` | Header, grouped main menu, page frame | platform, identity |
| `insights` | Dashboard and reports (read-only) | all business modules |
| `onboarding` | Start-up, new entities, copying a setup, demo data, entity settings | all |

`app/` is the **composition root**: pages and API routes wire modules together. For example,
`app/api/_ports.ts` hands inventory's "production runs" to the recipe screens.

## Rules

1. **Public entries only.** Another module imports `@/modules/x` (server API, marked `server-only`),
   `@/modules/x/client` (screens, types, pure helpers) or `@/modules/x/schema` (tables). Never deep
   files. Inside a module, use relative imports.
2. **One writer per table.** Only the owning module inserts, updates or deletes its rows. Read-only
   joins to a *lower* module's tables are allowed (reports, look-ups).
3. **Upward needs go through events or ports**, never imports:
   - *Events* (`platform/events.ts` → `modules/events`): `sales.day_closed`, `sales.day_reopened`,
     `procurement.goods_received`, `inventory.materials_out`. Finance listens and posts vouchers
     **in the same transaction**, so stock and books can't disagree. Adding a listener means adding
     it to the bus list; publishers don't change (open/closed).
   - *Ports* (dependency inversion): the catalog asks "were decimals recorded for this item?"
     through `FractionalQuantityCheck`, and recipes ask "how many production runs used this
     version?" through `RecipeRuns`. Lower modules declare the question; higher modules answer it;
     `app/api/_ports.ts` connects them.
4. **"Is this item used?"** is answered from the database's own foreign keys
   (`catalog/usage.ts`), so a new module that refers to items is covered without code changes.
5. **Start-up** (`instrumentation.ts` → `onboarding.bootstrap`) makes sure every entity has its
   roles and chart of accounts. An empty database gets:
   - in development: the demo temple;
   - in production: one entity and an `admin` who must change their password at first sign-in
     (`BOOTSTRAP_ADMIN_PASSWORD`, `BOOTSTRAP_ENTITY_NAME`; `BOOTSTRAP_DEMO=true` for a training
     server).

   The build never opens the database.

## Security baseline

- Every API route goes through `guarded` / `open`: a same-origin check on writes (CSRF), then a
  permission check. Inputs are parsed with zod.
- Request bodies are size-capped while they are read: 1 MB for JSON, 10 MB for photos. The type
  of an uploaded photo is decided from its bytes, not from what the browser claims.
- Sign-in:
  - per-account lockout in the database, plus a bounded per-address limit;
  - the same timing for unknown users;
  - the session token lives in an httpOnly, SameSite cookie (Secure in production);
  - the redirect after sign-in accepts only same-site paths.
- Headers on every response:
  - CSP;
  - `frame-ancestors 'none'` and `X-Frame-Options: DENY`;
  - `nosniff`;
  - referrer and permissions policy;
  - HSTS in production.
- Logo and banner addresses accept only `https://` or site paths, so they can't inject into CSS
  or HTML. AI-provider errors are logged on the server and never shown to the browser.
- `npm audit` reports 0 vulnerabilities; dev-tool esbuild is pinned via `overrides`.

## Resource hygiene

- One database pool per process, reused across hot reloads. The rate-limit table is bounded
  (10,000 keys).
- Screens remove every listener and timer when they close (`useDismiss`, effect clean-ups).
  Autosave retries stop when the screen closes (the local draft keeps the edits). Photo previews
  are released (`useObjectUrl`).
- Independent reads run in parallel (`Promise.all`): dashboard, statements, reports, setup screen.
