import { runReminders } from "@/modules/billing";
import { guarded } from "@/modules/identity";
import { deliver } from "@/modules/messaging";

/** POST: send this business's due reminders now (instead of waiting for the next minute's tick) and flush the queue. */
export const POST = guarded("messages.manage", async (_req, me) => {
  const reminders = await runReminders(new Date(), me.orgId);
  const delivered = await deliver();
  return { reminders, delivered };
});
