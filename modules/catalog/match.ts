import type { ItemDTO } from "./types";

/** Lowercase, drop spaces/punctuation, fold common spelling variants (laddoo→laddu, pulihara→pulihora…). */
function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "")
    .replace(/oo/g, "u")
    .replace(/ee/g, "i")
    .replace(/aa/g, "a")
    .replace(/w/g, "v")
    .replace(/th/g, "t")
    .replace(/dh/g, "d");
}

function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

function closeness(x: string, y: string): number {
  if (!x || !y) return 0;
  if (x === y) return 1;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

/** the words in any order: "500 ml rose water", "rose water 500ml" and "Rose water 500 ml" are one product */
function wordsSorted(s: string): string {
  return s
    .toLowerCase()
    .replace(/(\d)([a-z])/g, "$1 $2")
    .split(/[^\p{L}\p{M}\p{N}.]+/u)
    .filter(Boolean)
    .sort()
    .join(" ");
}

/** "500 ml" → "500ml", "1 L" and "1000ml" → "1000ml", "1kg" → "1000g" (null when the text names no size) */
function sizeIn(s: string): string | null {
  const m = s.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(ml|ltrs?|litres?|liters?|l|gms?|grams?|g|kgs?|kg)(?![a-z])/);
  if (!m) return null;
  const n = Number(m[1]);
  if (m[2] === "ml") return `${n}ml`;
  if (m[2].startsWith("k")) return `${n * 1000}g`;
  if (m[2].startsWith("g")) return `${n}g`;
  return `${n * 1000}ml`;
}

const withoutSizeWords = (s: string) => s.toLowerCase().replace(/(\d+(?:\.\d+)?)\s*(ml|ltrs?|litres?|liters?|l|gms?|grams?|g|kgs?|kg)(?![a-z])/, " ");

function similarity(a: string, b: string): number {
  const score = Math.max(closeness(normalizeName(a), normalizeName(b)), closeness(normalizeName(wordsSorted(a)), normalizeName(wordsSorted(b))));
  // "rose water 200 ml" is not the 500 ml bottle, however alike the words look
  const x = sizeIn(a);
  const y = sizeIn(b);
  if (x && y && x !== y) return Math.min(score, 0.5);
  // the same size in other words ("1000ml", "1 L"): the rest of the name decides
  if (x && y) return Math.max(score, closeness(normalizeName(wordsSorted(withoutSizeWords(a))), normalizeName(wordsSorted(withoutSizeWords(b)))));
  return score;
}

/** Best item for free text read off a sheet, or null if nothing is close enough. */
export function matchItem(text: string, items: ItemDTO[], min = 0.72): { item: ItemDTO; score: number } | null {
  let best: { item: ItemDTO; score: number } | null = null;
  for (const item of items) {
    const score = Math.max(similarity(text, item.name), item.nameLocal ? similarity(text, item.nameLocal) : 0, item.code ? similarity(text, item.code) : 0);
    if (!best || score > best.score) best = { item, score };
  }
  return best && best.score >= min ? best : null;
}

/** Combobox filter: prefix/substring on either name, then fuzzy. */
export function searchItems(query: string, items: ItemDTO[]): ItemDTO[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const scored = items
    .map((it) => {
      const en = it.name.toLowerCase();
      const local = it.nameLocal ?? "";
      const code = (it.code ?? "").toLowerCase();
      let score = 0;
      if (code && code === q) score = 4;
      else if (en.startsWith(q) || (local && local.startsWith(q)) || (code && code.startsWith(q))) score = 3;
      else if (en.includes(q) || (local && local.includes(q))) score = 2;
      else if (Math.max(similarity(q, it.name), local ? similarity(q, local) : 0) >= 0.6) score = 1;
      return { it, score };
    })
    .filter((s) => s.score > 0);
  return scored.sort((a, b) => b.score - a.score).map((s) => s.it);
}
