import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translate } from "@/modules/platform/i18n/core";
import { te, TE_AREAS } from "@/modules/platform/i18n/te";

const ROOT = path.resolve(__dirname, "../..");
const walk = (dir: string): string[] =>
  readdirSync(path.join(ROOT, dir)).flatMap((f) => {
    const rel = `${dir}/${f}`;
    return statSync(path.join(ROOT, rel)).isDirectory() ? walk(rel) : /\.tsx?$/.test(f) ? [rel] : [];
  });
const sources = [...walk("app"), ...walk("modules")].filter((f) => !f.startsWith("modules/platform/i18n/"));

/** Literal English passed to tr("…"), msg("…") or <T>…</T>. */
const STRING = `("(?:[^"\\\\\\n]|\\\\.)*")`;
const CALLS = [new RegExp(`(?<![\\w.])(?:tr|msg)\\(\\s*${STRING}`, "g")];
const used = new Map<string, string>();
for (const file of sources) {
  const src = readFileSync(path.join(ROOT, file), "utf8");
  for (const re of CALLS) for (const m of src.matchAll(re)) used.set(JSON.parse(m[1]) as string, file);
  for (const m of src.matchAll(/<T(?:\s+vars=\{[^}]*\}\})?>([^<{]+)<\/T>/g)) used.set(m[1], file);
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("Telugu", () => {
  it("covers every literal the screens translate", () => {
    expect(used.size).toBeGreaterThan(300);
    // symbols, brand names and codes read the same in both languages
    const missing = [...used].filter(([text]) => te[text] === undefined && /[A-Za-z]{2,}/.test(text)).map(([text, file]) => `${file}: ${text}`);
    expect(missing).toEqual([]);
  });

  it("keeps the same placeholders as the English", () => {
    const bad = Object.entries(te).filter(([en, t]) => placeholders(en).join() !== placeholders(t).join());
    expect(bad).toEqual([]);
  });

  it("gives one translation per English text", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const [area, dict] of Object.entries(TE_AREAS))
      for (const [en, t] of Object.entries(dict)) {
        if (seen.has(en) && seen.get(en) !== t) clashes.push(`${area}: ${en}`);
        seen.set(en, t);
      }
    expect(clashes).toEqual([]);
  });

  it("translates exact text, assembled server messages and data names", () => {
    const dict = { "Close": "మూసివేయి", "{n} items": "{n} వస్తువులు", "Not enough stock for {item}": "{item} నిల్వ చాలదు" };
    expect(translate(dict, "Close")).toBe("మూసివేయి");
    expect(translate(dict, "{n} items", { n: 3 })).toBe("3 వస్తువులు");
    expect(translate(dict, "Not enough stock for Laddu", undefined, (s) => (s === "Laddu" ? "లడ్డు" : undefined))).toBe("లడ్డు నిల్వ చాలదు");
    expect(translate(dict, "Something new")).toBe("Something new");
    expect(translate(undefined, "{n} items", { n: 2 })).toBe("2 items");
  });
});
