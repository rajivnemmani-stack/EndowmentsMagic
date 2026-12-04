/** Quantity rules — shared by the browser grid, OCR import and the API. */
export const QTY_MAX = 10000;
export const QTY_DECIMALS = 2;

export type QtyError = "required" | "format" | "decimals" | "whole" | "min" | "max";
export type QtyResult = { ok: true; value: number } | { ok: false; error: QtyError };

/**
 * Keystroke filter for the qty input: digits and one ".", at most 2 decimals,
 * no "." at all for whole-number units (pcs). Never produces more than 5 integer digits.
 */
export function sanitizeQtyInput(raw: string, allowDecimal: boolean): string {
  let s = raw.replace(/[^\d.]/g, "");
  if (!allowDecimal) s = s.replace(/\./g, "");
  const dot = s.indexOf(".");
  if (dot !== -1) {
    const intPart = s.slice(0, dot).slice(0, 5);
    const dec = s.slice(dot + 1).replace(/\./g, "").slice(0, QTY_DECIMALS);
    return `${intPart}.${dec}`;
  }
  return s.slice(0, 5);
}

export function parseQty(raw: string, allowDecimal: boolean): QtyResult {
  const s = raw.trim();
  if (s === "") return { ok: false, error: "required" };
  if (!/^\d*\.?\d*$/.test(s) || s === ".") return { ok: false, error: "format" };
  const [, dec = ""] = s.split(".");
  if (dec.length > QTY_DECIMALS) return { ok: false, error: "decimals" };
  const value = Number(s);
  if (!Number.isFinite(value)) return { ok: false, error: "format" };
  if (!allowDecimal && !Number.isInteger(value)) return { ok: false, error: "whole" };
  if (value <= 0) return { ok: false, error: "min" };
  if (value > QTY_MAX) return { ok: false, error: "max" };
  return { ok: true, value: Math.round(value * 100) / 100 };
}

/** Same rules for an already-numeric value (API payloads, OCR output). */
export function validateQtyNumber(value: number, allowDecimal: boolean): QtyResult {
  if (!Number.isFinite(value)) return { ok: false, error: "format" };
  if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return { ok: false, error: "decimals" };
  if (!allowDecimal && !Number.isInteger(value)) return { ok: false, error: "whole" };
  if (value <= 0) return { ok: false, error: "min" };
  if (value > QTY_MAX) return { ok: false, error: "max" };
  return { ok: true, value: Math.round(value * 100) / 100 };
}

export function formatQty(value: number, allowDecimal: boolean, locale = "en-IN"): string {
  return value.toLocaleString(locale, {
    minimumFractionDigits: allowDecimal ? 2 : 0,
    maximumFractionDigits: allowDecimal ? 2 : 0,
  });
}
