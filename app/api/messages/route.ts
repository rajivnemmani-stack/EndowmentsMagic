import { connection } from "next/server";
import type { MessagesBundle } from "@/modules/assistant/client";
import { plannedReminders } from "@/modules/billing";
import { guarded } from "@/modules/identity";
import { emailLive, listMessages, listPlatformMessages, whatsappLive } from "@/modules/messaging";
import { listClients } from "@/modules/parties";
import { getOrg, NO_PARAMS } from "@/modules/platform";
import { DEFAULT_REMINDERS } from "@/modules/platform/client";

/** GET ?phone= — messages sent and received in this entity, which channels are live, contacts and reminder settings. */
const load = guarded("messages.view", async (req, me): Promise<MessagesBundle> => {
  const phone = new URL(req.url).searchParams.get("phone") ?? undefined;
  const billing = me.tenant.modules.includes("billing") && !me.tenant.suspended;
  const [messages, clients, org] = await Promise.all([listMessages(me.orgId, { phone }), listClients(me.orgId), getOrg(me.orgId)]);
  const settings = { ...DEFAULT_REMINDERS, ...org.settings.reminders };
  const planned = billing ? await plannedReminders(me.orgId, settings) : [];
  return {
    ...messages,
    channels: { whatsapp: whatsappLive(), email: emailLive() },
    contacts: clients.filter((c) => c.active && c.phone).map((c) => ({ name: c.name, phone: c.phone!, reseller: c.isReseller })),
    myPhone: me.phone,
    reminders: billing ? { settings, planned: planned.map((p) => ({ name: p.name, phone: p.phone, bills: p.open.length, total: Math.round(p.open.reduce((s, b) => s + b.balance, 0) * 100) / 100 })) } : null,
    platformMail: me.isPlatformAdmin ? await listPlatformMessages() : null,
  };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
