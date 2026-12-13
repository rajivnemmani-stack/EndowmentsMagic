/**
 * Pack sizes: one product (Rose water) comes in sizes (50 ml, 500 ml, 1 L), each with its own price
 * and stock. Each size is stored as its own item, named "Rose water 500 ml", so every bill, stock
 * list, report and WhatsApp message shows the size without knowing about sizes.
 */
export const SIZE_UNITS = ["ml", "l", "g", "kg"] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];

/** 500, "ml" → "500 ml"; 1.5, "l" → "1.5 L"; null → "" */
export function sizeLabel(size: number | null | undefined, unit: SizeUnit | string | null | undefined): string {
  if (size == null || !unit) return "";
  const n = Number(size).toLocaleString("en-IN", { maximumFractionDigits: 3, useGrouping: false });
  return `${n} ${unit === "l" ? "L" : unit}`;
}

/** "Rose water" + 500 ml → "Rose water 500 ml" (the name everything else shows) */
export function sizedName(base: string, size: number | null | undefined, unit: SizeUnit | string | null | undefined): string {
  const s = sizeLabel(size, unit);
  return s ? `${base.trim()} ${s}` : base.trim();
}

/** "Rose water 500 ml" with its size 500 ml → "Rose water" (the Telugu name is kept whole) */
export function withoutSize(name: string, size: number | null | undefined, unit: SizeUnit | string | null | undefined): string {
  const s = sizeLabel(size, unit);
  return s && name.endsWith(` ${s}`) ? name.slice(0, -s.length - 1) : name;
}

/**
 * A size written inside a name, as products were made before sizes existed:
 * "500 ml Rosewater", "Rose Water 200 ml", "Putta Matti 1kg" → the name without it, and the size.
 */
export function sizeInName(name: string): { base: string; size: number; unit: SizeUnit } | null {
  const m = name.match(/(^|\s)(\d+(?:\.\d+)?)\s*(ml|ltrs?|litres?|liters?|l|gms?|grams?|g|kgs?|kg)(?=\s|$)/i);
  if (!m) return null;
  const word = m[3].toLowerCase();
  const unit: SizeUnit = word === "ml" ? "ml" : word.startsWith("k") ? "kg" : word.startsWith("g") ? "g" : "l";
  const base = (name.slice(0, m.index) + " " + name.slice((m.index ?? 0) + m[0].length)).replace(/\s+/g, " ").trim();
  const size = Number(m[2]);
  return base && size > 0 ? { base, size, unit } : null;
}

/** what groups sizes into one product: the name, any case and spacing ("Rosewater" is "Rose Water") */
export const productKey = (base: string) => base.toLowerCase().replace(/\s+/g, "");
