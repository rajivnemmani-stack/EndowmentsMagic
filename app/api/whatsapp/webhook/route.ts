import { connection } from "next/server";
import { handleInbound } from "@/modules/assistant";
import { applyStatus, recordInbound, validWhatsAppSignature, whatsappConfig } from "@/modules/messaging";
import { parseWhatsAppWebhook } from "@/modules/messaging/client";

/**
 * WhatsApp Cloud API webhook.
 * GET: Meta's one-time verification (hub.challenge echoed when the verify token matches).
 * POST: incoming messages and delivery receipts, signed with the app secret. Answered 200
 * quickly; each message is stored once (Meta retries) and then handled.
 */
export async function GET(req: Request) {
  await connection();
  const p = new URL(req.url).searchParams;
  const token = whatsappConfig().verifyToken;
  if (p.get("hub.mode") === "subscribe" && token && p.get("hub.verify_token") === token) return new Response(p.get("hub.challenge") ?? "", { status: 200 });
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  await connection();
  const raw = await req.text();
  if (!validWhatsAppSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Bad signature", { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const p = parseWhatsAppWebhook(json);
  for (const s of p.statuses) await applyStatus(s.id, s.status, s.error);
  for (const m of p.messages) {
    const row = await recordInbound({ orgId: null, channel: "whatsapp", from: m.from, fromName: m.name, body: m.text, providerMessageId: m.id, raw: m });
    if (!row) continue; // already handled (Meta retried)
    try {
      await handleInbound({ inboxId: row.id, from: m.from, body: m.text });
    } catch (e) {
      console.error("[whatsapp] handling failed", e);
    }
  }
  return Response.json({ ok: true });
}
