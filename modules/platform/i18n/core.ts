/**
 * Screen text translation (pure; no React, so server pages and tests can use it too).
 *
 * The English sentence is the key: tr("Close the day"), tr("{n} items", { n }). Telugu lives in
 * ./te/<area>.ts. Anything missing falls back to the English text, and tests/unit/i18n.test.ts
 * fails when a literal used in a screen has no Telugu entry.
 *
 * Text that arrives already assembled (API error messages, report headings, voucher narrations)
 * is matched against the same entries: a key with {placeholders} also works as a pattern.
 */
export type Vars = Record<string, string | number>;
export type Dictionary = Record<string, string>;

/** Marks a literal for translation where it can't be translated yet (e.g. a lookup table). */
export const msg = <T extends string>(text: T): T => text;

export const fill = (s: string, vars?: Vars) =>
  vars ? s.replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all)) : s;

interface Pattern {
  re: RegExp;
  names: string[];
  to: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function compile(dict: Dictionary): Pattern[] {
  return Object.entries(dict)
    .map(([en, to]) => ({ en, to, literal: en.replace(/\{\w+\}/g, "") }))
    // a key that is nearly all placeholders would match anything
    .filter((e) => e.literal !== e.en && /[A-Za-z]{3,}/.test(e.literal))
    .sort((a, b) => b.literal.length - a.literal.length) // most specific first
    .map(({ en, to }) => {
      const names: string[] = [];
      const source = en
        .split(/(\{\w+\})/)
        .map((part) => {
          const m = /^\{(\w+)\}$/.exec(part);
          if (!m) return escape(part);
          names.push(m[1]);
          return "([\\s\\S]+?)";
        })
        .join("");
      return { re: new RegExp(`^${source}$`), names, to };
    });
}

const compiled = new WeakMap<Dictionary, Pattern[]>();

/** `lookup` resolves data names (items, storage places…) that are not part of the dictionary. */
export function translate(dict: Dictionary | undefined, text: string, vars?: Vars, lookup?: (s: string) => string | undefined): string {
  if (!dict) return fill(text, vars);
  const exact = dict[text] ?? (vars ? undefined : lookup?.(text));
  if (exact !== undefined) return fill(exact, vars);
  if (vars) return fill(text, vars);
  let patterns = compiled.get(dict);
  if (!patterns) compiled.set(dict, (patterns = compile(dict)));
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    return fill(p.to, Object.fromEntries(p.names.map((n, i) => [n, translate(dict, m[i + 1], undefined, lookup)])));
  }
  return text;
}
