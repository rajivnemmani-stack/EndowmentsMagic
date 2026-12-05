import type { ItemDTO } from "@/modules/catalog/client";
import type { LineDTO } from "./types";

interface Totals {
  count: number;
  /** one entry per unit, in the order units first appear in the item master */
  byUnit: { unit: string; total: number; allowDecimal: boolean }[];
  reviewCount: number;
}

/** Footer totals: quantities are only summed within the same unit — never across units. */
export function computeTotals(lines: LineDTO[], itemsById: Map<number, ItemDTO>): Totals {
  const sums = new Map<string, { cents: number; allowDecimal: boolean; order: number }>();
  let reviewCount = 0;
  for (const l of lines) {
    const it = itemsById.get(l.itemId);
    if (!it) continue;
    const s = sums.get(it.unit) ?? { cents: 0, allowDecimal: it.allowDecimal, order: it.sortOrder };
    // integer paise-style arithmetic avoids 0.1 + 0.2 drift
    s.cents += Math.round(l.qty * 100);
    s.order = Math.min(s.order, it.sortOrder);
    sums.set(it.unit, s);
    if (l.needsReview) reviewCount++;
  }
  return {
    count: lines.length,
    byUnit: [...sums.entries()]
      .sort((a, b) => a[1].order - b[1].order)
      .map(([unit, s]) => ({ unit, total: s.cents / 100, allowDecimal: s.allowDecimal })),
    reviewCount,
  };
}

/** Default period = next month (projections are made ahead of time). */
export function nextPeriod(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function isPeriod(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}
