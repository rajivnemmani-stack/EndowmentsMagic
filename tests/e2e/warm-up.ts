/**
 * Before any test: open every screen once, so the dev server has compiled it.
 *
 * Tests run against `next dev`, which compiles a page the first time it is asked for. On a cold
 * server with several workers at once that first compile can take longer than a test waits, so a
 * screen looked "missing" and an unrelated test failed. Asking for each page here, one after the
 * other, pays that cost before any test is timed.
 */
const PAGES = [
  "/login", "/", "/bills", "/inventory", "/purchases", "/spent", "/reports", "/messages", "/approvals", "/users", "/platform",
  "/settings", "/account", "/masters/finished-goods", "/masters/prices", "/dashboard", "/payments", "/accounts", "/projections", "/sales",
  "/forgot", "/reset", "/invite",
];

export default async function warmUp() {
  const base = `http://localhost:${Number(process.env.E2E_PORT ?? 3000)}`;
  for (const p of PAGES) {
    try {
      await fetch(base + p, { signal: AbortSignal.timeout(120_000) });
    } catch {
      // a page that fails here fails properly in its own test, with a clear message
    }
  }
}
