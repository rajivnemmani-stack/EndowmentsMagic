/** Runs once when the server starts, before it handles requests (Next.js). */
export async function register() {
  // not while building: the build must never open (or write to) the database
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { bootstrap } = await import("@/modules/onboarding");
  await bootstrap();
}
