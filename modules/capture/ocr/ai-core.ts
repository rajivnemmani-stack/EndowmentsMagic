import { validateQtyNumber } from "@/modules/platform/client";
import { type ItemDTO, matchItem } from "@/modules/catalog/client";
import type { OcrRow } from "../types";

/**
 * AI fallback core (no Next.js dependency, so scripts/ocr-bakeoff.ts can use it too).
 * App code imports it through ./ai-fallback, which adds the server-only guard.
 *
 * AI fallback for sheets that are NOT the printed form (free-form handwriting).
 * Any OpenAI-compatible endpoint works; OpenRouter and Groq are pre-wired.
 * Every row it returns is marked "needs review" — the EO confirms against the photo.
 */

interface Provider {
  name: string;
  baseUrl: string;
  apiKey: string | undefined;
  model: string;
}

export const PROVIDERS = {
  openrouter: () => ({
    name: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.OPENROUTER_MODEL || "qwen/qwen3.8-flash",
  }),
  groq: () => ({
    name: "groq",
    baseUrl: "https://api.groq.com/openai/v1",
    apiKey: process.env.GROQ_API_KEY,
    model: process.env.GROQ_MODEL || "qwen/qwen3.6-27b",
  }),
} satisfies Record<string, () => Provider>;

export type ProviderName = keyof typeof PROVIDERS;

function activeProvider(): Provider {
  const name = (process.env.OCR_PROVIDER || "openrouter") as ProviderName;
  return (PROVIDERS[name] ?? PROVIDERS.openrouter)();
}

export class AiNotConfigured extends Error {}

const ORG_WORDS: Record<string, string> = {
  temple: "a temple (prasadam and other offerings)",
  retail: "a retail shop",
  restaurant: "a restaurant",
  manufacturing: "a manufacturing unit",
  other: "a business",
};

interface OrgContext {
  orgType: string;
  localLanguage: string | null;
}

function buildPrompt(items: ItemDTO[], org?: OrgContext): string {
  const list = items.map((i) => `${i.id}: ${i.name}${i.nameLocal ? ` / ${i.nameLocal}` : ""} (${i.unit})`).join("\n");
  const lang = org?.localLanguage ? new Intl.DisplayNames(["en"], { type: "language" }).of(org.localLanguage) : null;
  return [
    `You read handwritten monthly sales projection sheets from ${ORG_WORDS[org?.orgType ?? "other"] ?? ORG_WORDS.other}.`,
    `Text may be ${lang ? `${lang} or English` : "in English"}. Extract every line that has an item and a quantity.`,
    "Match each line to one of these known items (id: name / local name (unit)):",
    list,
    "",
    'Reply with JSON only: {"rows":[{"item_id":<id or null if no match>,"text":"<item as written>","qty":<number>}]}',
    "Rules: qty is the projected quantity as a plain number (no units, no commas). Ignore serial numbers,",
    "totals, signatures and dates. If a quantity is illegible, omit that row. Do not invent rows.",
  ].join("\n");
}

function extractJson(s: string): unknown {
  const cleaned = s.replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("model did not return JSON");
  return JSON.parse(cleaned.slice(start, end + 1));
}

interface AiReadResult {
  rows: OcrRow[];
  issues: { text: string; reason: string; read: string }[];
  provider: string;
  model: string;
  ms: number;
}

export async function aiReadSheet(
  imageDataUrl: string,
  items: ItemDTO[],
  org?: OrgContext,
  provider: Provider = activeProvider(),
): Promise<AiReadResult> {
  if (!provider.apiKey) throw new AiNotConfigured(`${provider.name} API key missing`);
  const t0 = Date.now();
  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${provider.apiKey}`,
      "content-type": "application/json",
      // OpenRouter attribution headers (optional) — generic app name, no personal data
      "x-title": "ERP Projections",
    },
    body: JSON.stringify({
      model: provider.model,
      temperature: 0,
      max_tokens: 2000,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: buildPrompt(items, org) },
        {
          role: "user",
          content: [
            { type: "text", text: "Extract the projection rows from this sheet." },
            { type: "image_url", image_url: { url: imageDataUrl } },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`${provider.name} ${res.status}: ${body.slice(0, 300)}`);
  }
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = json.choices?.[0]?.message?.content ?? "";
  const parsed = extractJson(content) as { rows?: { item_id?: unknown; text?: unknown; qty?: unknown }[] };

  const byId = new Map(items.map((i) => [i.id, i]));
  const rows: OcrRow[] = [];
  const issues: AiReadResult["issues"] = [];
  const seen = new Set<number>();
  for (const r of parsed.rows ?? []) {
    const text = typeof r.text === "string" ? r.text : "";
    const qty = typeof r.qty === "number" ? r.qty : Number(String(r.qty ?? "").replace(/,/g, ""));
    let item = typeof r.item_id === "number" ? byId.get(r.item_id) : undefined;
    // trust but verify: the written text must plausibly match the id the model chose
    if (item && text && matchItem(text, [item], 0.45) === null) item = undefined;
    if (!item && text) item = matchItem(text, items)?.item;
    if (!item) {
      issues.push({ text, reason: "unknown_item", read: String(r.qty ?? "") });
      continue;
    }
    if (seen.has(item.id)) {
      issues.push({ text, reason: "duplicate", read: String(r.qty ?? "") });
      continue;
    }
    const v = validateQtyNumber(qty, item.allowDecimal);
    if (!v.ok) {
      issues.push({ text: text || item.name, reason: v.error, read: String(r.qty ?? "") });
      continue;
    }
    seen.add(item.id);
    rows.push({ itemId: item.id, qty: v.value, confidence: 0.5, needsReview: true, reason: "ai" });
  }
  return { rows, issues, provider: provider.name, model: provider.model, ms: Date.now() - t0 };
}
