/**
 * The WhatsApp Cloud API webhook payload, reduced to what the app uses. Pure (testable).
 * Shape: entry[].changes[].value.{ metadata.phone_number_id, contacts[], messages[], statuses[] }.
 */
export interface IncomingWhatsApp {
  phoneNumberId: string | null;
  messages: { id: string; from: string; name: string | null; text: string; timestamp: number }[];
  statuses: { id: string; status: "sent" | "delivered" | "read" | "failed"; error: string | null }[];
}

type Obj = Record<string, unknown>;
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function parseWhatsAppWebhook(body: unknown): IncomingWhatsApp {
  const out: IncomingWhatsApp = { phoneNumberId: null, messages: [], statuses: [] };
  for (const entry of arr((body as Obj)?.entry))
    for (const change of arr(entry.changes)) {
      const value = (change.value ?? {}) as Obj;
      out.phoneNumberId ??= str((value.metadata as Obj | undefined)?.phone_number_id);
      const names = new Map(arr(value.contacts).map((c) => [str(c.wa_id), str((c.profile as Obj | undefined)?.name)]));
      for (const m of arr(value.messages)) {
        const from = str(m.from);
        const id = str(m.id);
        if (!from || !id) continue;
        // text, a tapped button, or a reply to an interactive message; media is noted, not read
        const text =
          str((m.text as Obj | undefined)?.body) ??
          str((m.button as Obj | undefined)?.text) ??
          str(((m.interactive as Obj | undefined)?.button_reply as Obj | undefined)?.title) ??
          (m.type ? `[${String(m.type)}]` : "");
        out.messages.push({ id, from, name: names.get(from) ?? null, text: text ?? "", timestamp: Number(m.timestamp ?? 0) });
      }
      for (const s of arr(value.statuses)) {
        const id = str(s.id);
        const status = str(s.status);
        if (!id || !status || !["sent", "delivered", "read", "failed"].includes(status)) continue;
        out.statuses.push({ id, status: status as IncomingWhatsApp["statuses"][number]["status"], error: str(arr(s.errors)[0]?.title) ?? str(arr(s.errors)[0]?.message) });
      }
    }
  return out;
}
