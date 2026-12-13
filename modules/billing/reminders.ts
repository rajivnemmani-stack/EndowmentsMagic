import "server-only";
import { eq } from "drizzle-orm";
import { clientsById } from "@/modules/parties";
import { isOldBalance, listDues, markReminded } from "@/modules/payments";
import { queueMessage } from "@/modules/messaging";
import { getDb } from "@/modules/platform";
import { organizations, tenants } from "@/modules/platform/schema";
import { DEFAULT_REMINDERS, type ReminderSettings, todayIST } from "@/modules/platform/client";
import { remindToday } from "./schedule";
import { reminderMessage } from "./text";

/**
 * Payment reminders, per bill, the way the trader does it by hand:
 *  - the customer gave a day ("tuesday", told to the owner or written in the app): nothing before
 *    it, a message asking for the money on that day, then every N days (default 3) until paid;
 *    a day earlier than the bill's due date counts too
 *  - no day given: every N days from the due date (bill date + credit days) until paid
 * Only during the day, and never to customers the owner switched off. One message per customer
 * lists all their open bills and the total. Runs every minute; the dedupe key makes it once a day.
 */

/** Hour of day in India (the reminders' quiet hours are local). */
const istHour = (d = new Date()) => (d.getUTCHours() + 5 + (d.getUTCMinutes() + 30 >= 60 ? 1 : 0)) % 24;
const dayOf = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10) : null);

export interface ReminderPlan {
  clientId: number;
  name: string;
  phone: string;
  dueIds: number[];
  open: { billNo: string; billDate: string; balance: number }[];
  /** today is a day they promised: the message says so */
  promisedToday: boolean;
}

/** Which customers get a reminder today in one entity (pure decision; nothing sent). */
export async function plannedReminders(orgId: number, s: ReminderSettings, today = todayIST()): Promise<ReminderPlan[]> {
  const open = (await listDues(orgId, "receive")).filter((d) => d.balance > 0 && (d.status === "open" || d.status === "part_paid"));
  const byClient = new Map<number, typeof open>();
  for (const d of open) byClient.set(d.partyId, [...(byClient.get(d.partyId) ?? []), d]);
  const db = await getDb();
  const people = await clientsById(db, orgId, [...byClient.keys()]);
  const out: ReminderPlan[] = [];
  for (const [clientId, ds] of byClient) {
    const c = people.get(clientId);
    if (!c || !c.active || !c.phone || c.remindersOff || !c.whatsappOptIn) continue;
    const ripe = ds.filter((d) => remindToday({ ...d, lastRemindedOn: dayOf(d.lastRemindedAt) }, s, today));
    if (!ripe.length) continue;
    const sorted = [...ds].sort((a, b) => (a.billDate < b.billDate ? -1 : a.billDate > b.billDate ? 1 : a.id - b.id));
    out.push({
      clientId,
      name: c.name,
      phone: c.phone,
      dueIds: sorted.map((d) => d.id),
      open: sorted.map((d) => ({ billNo: d.billNo ?? d.docNo, billDate: d.billDate, balance: d.balance, old: isOldBalance(d) })),
      promisedToday: ripe.some((d) => d.promisedOn === today),
    });
  }
  return out;
}

/** Queue today's reminders for every entity that has them switched on (inside its hours), or only one entity. */
export async function runReminders(now = new Date(), onlyOrgId?: number): Promise<{ queued: number }> {
  const db = await getDb();
  const orgs = await db.select({ id: organizations.id, settings: organizations.settings, modules: tenants.modules, status: tenants.status }).from(organizations).innerJoin(tenants, eq(tenants.id, organizations.tenantId));
  const today = todayIST();
  const hour = istHour(now);
  const template = process.env.WHATSAPP_REMINDER_TEMPLATE || null;
  let queued = 0;
  for (const o of orgs) {
    const s = { ...DEFAULT_REMINDERS, ...(o.settings?.reminders ?? {}) };
    if (onlyOrgId !== undefined && o.id !== onlyOrgId) continue;
    if (!s.enabled || o.status !== "active" || !o.modules.includes("billing")) continue;
    if (hour < s.fromHour || hour >= s.toHour) continue;
    for (const p of await plannedReminders(o.id, s, today)) {
      const total = p.open.reduce((x, b) => x + b.balance, 0);
      const row = await queueMessage(db, {
        orgId: o.id,
        channel: "whatsapp",
        to: p.phone,
        toName: p.name,
        body: reminderMessage(p.name, p.open, p.promisedToday),
        template,
        templateParams: template ? [p.name, String(p.open.length), String(Math.round(total * 100) / 100)] : null,
        ref: p.open.map((b) => b.billNo).join(","),
        dedupeKey: `reminder:${o.id}:${p.clientId}:${today}`,
      });
      if (row) {
        await markReminded(db, o.id, p.dueIds);
        queued++;
      }
    }
  }
  return { queued };
}
