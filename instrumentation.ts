/** Runs once when the server starts, before it handles requests (Next.js). */
export async function register() {
  // not while building: the build must never open (or write to) the database
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { bootstrap } = await import("@/modules/onboarding");
  await bootstrap();
  // background work for a long-running server (hosted cron can call /api/cron/tick instead)
  if (process.env.BACKGROUND_TICK !== "false") {
    const { tick } = await import("@/app/api/cron/tick/run");
    const g = globalThis as unknown as { __tpTick?: ReturnType<typeof setInterval> };
    if (g.__tpTick) clearInterval(g.__tpTick);
    g.__tpTick = setInterval(() => tick().catch((e) => console.error("[tick]", e)), 60_000);
  }
}
