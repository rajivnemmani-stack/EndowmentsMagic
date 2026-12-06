import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Message providers. Configured from the environment; with nothing configured every message is
 * recorded but not sent ("log"), so the whole flow can be tried on a laptop and read on the
 * Messages screen.
 *
 * WhatsApp: the official WhatsApp Business Platform (Cloud API), the only route Meta allows for
 * automated messages (unofficial WhatsApp Web automation gets numbers banned).
 * Email: Resend's HTTP API.
 */

export interface SendRequest {
  channel: "whatsapp" | "email";
  to: string;
  subject: string | null;
  body: string;
  /** WhatsApp template and its body parameters: required when the person has not written in the last 24 hours */
  template: string | null;
  templateParams: string[] | null;
  /** WhatsApp: the person wrote to us in the last 24 hours, so free text is allowed */
  inWindow: boolean;
}

export type SendResult = { ok: true; provider: string; id: string | null; skipped?: string } | { ok: false; provider: string; error: string; retry: boolean };

export function whatsappConfig() {
  return {
    token: process.env.WHATSAPP_TOKEN || null,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || null,
    appSecret: process.env.WHATSAPP_APP_SECRET || null,
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || null,
    apiVersion: process.env.WHATSAPP_API_VERSION || "v23.0",
    templateLanguage: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en",
  };
}

export const whatsappLive = () => !!(whatsappConfig().token && whatsappConfig().phoneNumberId);
export const emailLive = () => !!(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export async function send(r: SendRequest): Promise<SendResult> {
  if (r.channel === "whatsapp") return whatsappLive() ? sendWhatsApp(r) : { ok: true, provider: "log", id: null, skipped: "WhatsApp is not set up: recorded only" };
  return emailLive() ? sendEmail(r) : { ok: true, provider: "log", id: null, skipped: "Email is not set up: recorded only" };
}

async function sendWhatsApp(r: SendRequest): Promise<SendResult> {
  const c = whatsappConfig();
  // outside the 24-hour window WhatsApp only accepts approved templates
  const useTemplate = !r.inWindow && !!r.template;
  if (!r.inWindow && !r.template) return { ok: false, provider: "whatsapp-cloud", error: "The person has not written in the last 24 hours, and this message has no approved template", retry: false };
  const payload = useTemplate
    ? {
        messaging_product: "whatsapp",
        to: r.to,
        type: "template",
        template: {
          name: r.template,
          language: { code: c.templateLanguage },
          components: r.templateParams?.length ? [{ type: "body", parameters: r.templateParams.map((text) => ({ type: "text", text })) }] : [],
        },
      }
    : { messaging_product: "whatsapp", to: r.to, type: "text", text: { body: r.body, preview_url: false } };
  try {
    const res = await fetch(`https://graph.facebook.com/${c.apiVersion}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok) return { ok: false, provider: "whatsapp-cloud", error: json.error?.message ?? `HTTP ${res.status}`, retry: res.status >= 500 || res.status === 429 };
    return { ok: true, provider: "whatsapp-cloud", id: json.messages?.[0]?.id ?? null };
  } catch (e) {
    return { ok: false, provider: "whatsapp-cloud", error: (e as Error).message, retry: true };
  }
}

async function sendEmail(r: SendRequest): Promise<SendResult> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [r.to], subject: r.subject ?? "", text: r.body }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) return { ok: false, provider: "resend", error: json.message ?? `HTTP ${res.status}`, retry: res.status >= 500 || res.status === 429 };
    return { ok: true, provider: "resend", id: json.id ?? null };
  } catch (e) {
    return { ok: false, provider: "resend", error: (e as Error).message, retry: true };
  }
}

/** Meta signs every webhook call with the app secret: anything unsigned or wrongly signed is refused. */
export function validWhatsAppSignature(rawBody: string, header: string | null): boolean {
  const secret = whatsappConfig().appSecret;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"));
  const given = Buffer.from(header.slice(7));
  return expected.length === given.length && timingSafeEqual(expected, given);
}
