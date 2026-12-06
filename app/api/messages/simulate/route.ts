import { z } from "zod";
import { handleInbound } from "@/modules/assistant";
import { guarded } from "@/modules/identity";
import { deliver, recordInbound } from "@/modules/messaging";
import { body } from "@/modules/platform";
import { phoneE164 } from "@/modules/platform/client";

const Input = z.object({ from: z.string().trim().min(6).max(20), body: z.string().trim().min(1).max(2000) });

/**
 * POST — pretend a WhatsApp message arrived (for trying the assistant without a WhatsApp number).
 * Goes through exactly the same handling as the real webhook.
 */
export const POST = guarded("messages.manage", async (req, me) => {
  const input = await body(req, Input);
  // the same form a real WhatsApp message has, so a conversation is one number however it was typed
  const from = phoneE164(input.from);
  const row = await recordInbound({ orgId: me.orgId, channel: "whatsapp", from, body: input.body, providerMessageId: null, raw: { simulatedBy: me.username } });
  if (!row) return { outcome: "duplicate" };
  const outcome = await handleInbound({ inboxId: row.id, from, body: input.body });
  await deliver();
  return { outcome };
});
