/** Money to paise (2 decimals). */
export const r2 = (v: number) => Math.round(v * 100) / 100;
/** Quantities to 3 decimals (grams / millilitres). */
export const q3 = (v: number) => Math.round(v * 1000) / 1000;
/** Rounded sum of money values. */
export const sum2 = (xs: number[]) => r2(xs.reduce((a, b) => a + b, 0));

/** A number for display, Indian digit grouping (1,20,000.5), up to `maxDp` decimals; "—" if not a number. */
export function formatNumber(v: number, maxDp = 4): string {
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString("en-IN", { maximumFractionDigits: maxDp });
}

/** Rupees with paise: ₹1,20,000.00 */
export const formatRupees = (n: number): string => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
