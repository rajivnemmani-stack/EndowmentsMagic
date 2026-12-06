/**
 * Reading WhatsApp messages written the way a small trader and his customers write them.
 * Pure (no database): every rule here is unit-tested. Anything it can't read is passed to the
 * owner as-is rather than guessed.
 */

import { addDays } from "@/modules/platform/client";

export interface ItemLine {
  /** the item as written ("rosewater", "goupanchakam") */
  text: string;
  qty: number;
  /** rate when written ("84*10=840", "@84"); null = use the customer's price */
  rate: number | null;
}

export type OwnerCommand =
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "help" }
  | { kind: "stock" }
  | { kind: "summary"; period: "today" | "month" }
  | { kind: "dues"; who: string | null }
  /** amount null = everything they owe ("received payment from Ramesh") */
  | { kind: "payment"; who: string; amount: number | null }
  /** the customer told the owner a day ("Ramesh will pay tuesday") */
  | { kind: "promise"; who: string; on: string }
  | { kind: "bill"; who: string; lines: ItemLine[] }
  | { kind: "unknown" };

export type CustomerMessage =
  | { kind: "auto_reply" }
  | { kind: "promise"; on: string }
  | { kind: "paid_claim" }
  | { kind: "reseller_sale"; sale: { text: string; qty: number; buyer: string; place: string | null; rate: number | null } }
  | { kind: "other" };

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const UNIT = String.raw`(?:doz(?:en)?s?|dz|pcs?|pieces?|box(?:es)?|kgs?|ltrs?|litres?|bottles?|packets?|pkts?)`;
const num = (s: string) => Number(s);

/** One item line: "10 doz rosewater 84*10=840", "rosewater 84*10=840", "10 rosewater @84", "rosewater 10". */
export function parseItemLine(line: string): ItemLine | null {
  const l = line.trim().replace(/[₹]/g, "").replace(/\s+/g, " ").replace(/\s*rs\.?$/i, "");
  if (!l) return null;
  // rate*qty(=amount): the trader's own way
  let m = new RegExp(String.raw`^(?:${NUM}\s*(?:${UNIT})?\s+)?([^\d@*=]+?)\s+${NUM}\s*[*x×]\s*${NUM}(?:\s*=\s*${NUM})?$`, "i").exec(l);
  if (m) {
    const [, leadQty, text, rate, qty] = m;
    return { text: text.trim(), qty: num(leadQty ?? qty), rate: num(rate) };
  }
  // qty unit item [@ rate]
  m = new RegExp(String.raw`^${NUM}\s*(?:${UNIT})?\s+([^\d@*=]+?)(?:\s*(?:@|at|rs\.?|-)\s*${NUM})?$`, "i").exec(l);
  if (m) return { text: m[2].trim(), qty: num(m[1]), rate: m[3] ? num(m[3]) : null };
  // item qty [unit] [@ rate]
  m = new RegExp(String.raw`^([^\d@*=]+?)\s+${NUM}\s*(?:${UNIT})?(?:\s*(?:@|at|rs\.?)\s*${NUM})?$`, "i").exec(l);
  if (m) return { text: m[1].trim(), qty: num(m[2]), rate: m[3] ? num(m[3]) : null };
  return null;
}

const DAY_WORDS = String.raw`today|tomorrow|tmrw|tmr|repu|ellundi|day after tomorrow|next week|month end|end of (?:the )?month|(?:next\s+)?(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday)?|aadivaram|adivaram|somavaram|mangalavaram|budhavaram|guruvaram|sukravaram|shukravaram|shanivaram|sanivaram|\d{1,2}(?:st|nd|rd|th)|\d{1,2}\s*[/-]\s*\d{1,2}|(?:on|by)\s+\d{1,2}`;

/** A message from the owner (or staff). `today` is needed to read days ("tuesday"). */
export function parseOwner(body: string, today = new Date().toISOString().slice(0, 10)): OwnerCommand {
  const text = body.trim();
  const lower = text.toLowerCase().replace(/[.!]+$/, "");
  if (/^(yes|y|ok|okay|confirm|save|haa|ha|avunu|sare)$/.test(lower)) return { kind: "yes" };
  if (/^(no|n|cancel|vaddu|wrong)$/.test(lower)) return { kind: "no" };
  if (/^(help|\?|menu|hi|hello)$/.test(lower)) return { kind: "help" };
  if (/^stock\b/.test(lower)) return { kind: "stock" };
  if (/^(today|sales|sales today)$/.test(lower)) return { kind: "summary", period: "today" };
  if (/^(profit|month|this month|sales month|p&l|pl)$/.test(lower)) return { kind: "summary", period: "month" };
  if (/^(dues|due|balance|pending)$/.test(lower)) return { kind: "dues", who: null };
  let m = /^(?:dues|due|balance|pending)\s+(?:of\s+)?(.+)$/i.exec(text) ?? /^(.+?)\s+(?:dues|due|balance|pending)$/i.exec(text);
  if (m) return { kind: "dues", who: m[1].trim() };
  // payments: "paid Ramesh 2000", "Ramesh paid 2000", "received 2000 from Ramesh", "received part 2000 from Ramesh",
  // "received payment from Ramesh" / "Ramesh paid full" (= all they owe)
  if (!text.includes("\n")) {
    const p = text
      .replace(/₹/g, "")
      .replace(/\b(?:part(?:ial)?(?:ly)?|payment|amount|money|the|of)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    const FULL = String.raw`(?:full|fully|all|everything|complete|in full|full amount|cleared|settled)`;
    m =
      new RegExp(String.raw`^(?:paid|received|recd|got)\s+(?:from\s+)?([^\d]+?)(?:\s+(${NUM.slice(1, -1)}|${FULL}))?(?:\s*rs)?$`, "i").exec(p) ??
      new RegExp(String.raw`^([^\d]+?)\s+(?:paid|gave|sent|cleared|settled)(?:\s+(${NUM.slice(1, -1)}|${FULL}))?(?:\s*rs)?$`, "i").exec(p);
    if (m && !/^(?:from|me)$/i.test(m[1].trim())) return { kind: "payment", who: m[1].trim(), amount: m[2] && /^\d/.test(m[2]) ? num(m[2]) : null };
    m = new RegExp(String.raw`^(?:received|recd|got)\s+${NUM}(?:\s*rs)?\s+(?:from\s+)?(.+)$`, "i").exec(p);
    if (m) return { kind: "payment", who: m[2].trim(), amount: num(m[1]) };
    // a day the customer told him: "Ramesh will pay tuesday", "promise Ramesh 15th", "Ramesh repu"
    m = new RegExp(String.raw`^(?:promise[ds]?\s+)?([^\d]+?)\s+(?:will\s+pay\s+|promised\s+|promises\s+|pays\s+|paying\s+|said\s+|says\s+)?(?:on\s+|by\s+)?(${DAY_WORDS})$`, "i").exec(text);
    if (m) {
      const on = promiseDate(/^\d{1,2}$/.test(m[2]) ? `on ${m[2]}` : m[2], today);
      if (on) return { kind: "promise", who: m[1].replace(/\s+(?:will|said|says)$/i, "").trim(), on };
    }
  }
  // a bill: first line names the customer ("bill Ramesh" or just "Ramesh"), then item lines
  const lines = text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  if (lines.length >= 2) {
    const who = lines[0].replace(/^(?:bill|invoice|order|sale)\s*(?:to|for)?\s*[:-]?\s*/i, "").trim();
    const items = lines.slice(1).filter((x) => !/^total\b/i.test(x) && !/^[\d\s+]+=/.test(x) && !/please make payment/i.test(x)).map(parseItemLine);
    if (who && items.length && items.every((i) => i !== null)) return { kind: "bill", who, lines: items as ItemLine[] };
  }
  m = /^(?:bill|invoice|order)\s+(?:to\s+|for\s+)?([^,:]+?)\s*[,:]\s*(.+)$/i.exec(text);
  if (m) {
    const items = m[2].split(/[,;]/).map(parseItemLine);
    if (items.length && items.every((i) => i !== null)) return { kind: "bill", who: m[1].trim(), lines: items as ItemLine[] };
  }
  return { kind: "unknown" };
}

const WEEKDAYS: [RegExp, number][] = [
  [/\b(sun(day)?|aadivaram|adivaram)\b/, 0],
  [/\b(mon(day)?|somavaram)\b/, 1],
  [/\b(tue(s(day)?)?|mangalavaram)\b/, 2],
  [/\b(wed(nesday)?|budhavaram)\b/, 3],
  [/\b(thu(rs(day)?)?|guruvaram)\b/, 4],
  [/\b(fri(day)?|sukravaram|shukravaram)\b/, 5],
  [/\b(sat(urday)?|shanivaram|sanivaram)\b/, 6],
];

/** "Tuesday", "tomorrow", "repu", "next week", "15th", "15/12" → a date on or after today, or null. */
export function promiseDate(text: string, today: string): string | null {
  const t = text.toLowerCase();
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  if (/\b(today|ivvala|eroju|ee roju)\b/.test(t)) return today;
  if (/\b(day after tomorrow|ellundi)\b/.test(t)) return addDays(today, 2);
  if (/\b(tomorrow|tmrw|tmr|repu)\b/.test(t)) return addDays(today, 1);
  if (/\bnext week\b/.test(t)) return addDays(today, ((1 - dow + 7) % 7) || 7); // the coming Monday
  if (/\b(month end|end of (the )?month)\b/.test(t)) {
    const d = new Date(`${today}T00:00:00Z`);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  }
  for (const [re, n] of WEEKDAYS) if (re.test(t)) return addDays(today, ((n - dow + 7) % 7) || 7);
  // a day of the month: "15th", "on 15", "15/12", "15-12"
  const m = /\b(\d{1,2})(?:st|nd|rd|th)?(?:\s*[/-]\s*(\d{1,2}))?\b/.exec(t);
  if (m && (/\d(st|nd|rd|th)\b/.test(t) || m[2] || /\b(on|by)\s+\d/.test(t))) {
    const day = Number(m[1]);
    const [y, mo] = today.split("-").map(Number);
    if (day < 1 || day > 31) return null;
    const month = m[2] ? Number(m[2]) : mo;
    if (month < 1 || month > 12) return null;
    let cand = new Date(Date.UTC(y, month - 1, day)).toISOString().slice(0, 10);
    if (cand < today) cand = m[2] ? new Date(Date.UTC(y + 1, month - 1, day)).toISOString().slice(0, 10) : new Date(Date.UTC(y, mo, day)).toISOString().slice(0, 10);
    return cand;
  }
  return null;
}

/** A message from a customer (or reseller) to the business number. */
export function parseCustomer(body: string, today: string, isReseller: boolean): CustomerMessage {
  const t = body.trim();
  const lower = t.toLowerCase();
  // business auto-replies ("Thank you for contacting us…") are not the customer talking
  if (/thank(s| you) for (contacting|your message|reaching|messaging)|we will (get back|respond|reply)|auto[- ]?reply|currently (away|unavailable)|away from (the )?(office|phone)|business hours/.test(lower)) return { kind: "auto_reply" };
  if (isReseller) {
    // "sold 5 doz rosewater to Lakshmi Stores, Guntur @90"
    const m = new RegExp(String.raw`^(?:sold\s+)?${NUM}\s*(?:${UNIT})?\s+(.+?)\s+to\s+([^,@]+?)(?:\s*,\s*([^@]+?))?(?:\s*(?:@|at|rs\.?)\s*${NUM})?$`, "i").exec(t);
    if (m) return { kind: "reseller_sale", sale: { qty: num(m[1]), text: m[2].trim(), buyer: m[3].trim(), place: m[4]?.trim() || null, rate: m[5] ? num(m[5]) : null } };
  }
  if (/\b(paid|sent|transferred|deposited|gpay|g pay|phonepe|phone pe|paytm|upi|neft|imps|done)\b/.test(lower) && !/\b(will|tomorrow|repu)\b/.test(lower)) return { kind: "paid_claim" };
  const on = promiseDate(t, today);
  if (on) return { kind: "promise", on };
  return { kind: "other" };
}

/** Loose name match for customers: "ramesh" finds "Ramesh Pooja Traders". */
export function bestName<T extends { name: string }>(query: string, list: T[]): { match: T | null; candidates: T[] } {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const q = norm(query);
  if (!q) return { match: null, candidates: [] };
  const exact = list.filter((x) => norm(x.name) === q);
  if (exact.length === 1) return { match: exact[0], candidates: exact };
  const words = q.split(" ");
  const starts = list.filter((x) => {
    const n = norm(x.name);
    return words.every((w) => n.split(" ").some((p) => p.startsWith(w)));
  });
  if (starts.length === 1) return { match: starts[0], candidates: starts };
  return { match: null, candidates: (starts.length ? starts : exact).slice(0, 5) };
}
