import "server-only";
import { runReminders } from "@/modules/billing";
import { deliver } from "@/modules/messaging";

/**
 * Periodic background work: queue today's due reminders, then send what is queued.
 * Runs every minute inside a long-running server, or from a hosted cron calling /api/cron/tick.
 * Every step is safe to run twice at once.
 */
export async function tick(): Promise<{ reminders: { queued: number }; delivered: { sent: number; failed: number } }> {
  const reminders = await runReminders();
  const delivered = await deliver();
  return { reminders, delivered };
}
