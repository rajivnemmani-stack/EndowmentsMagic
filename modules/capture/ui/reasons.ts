import { msg } from "@/modules/platform/client";

/**
 * Why a box on a photographed sheet could not be read, in plain words. English screens show the
 * short code as before; other languages show the translated phrase (see ocrReason).
 */
const REASON_TEXT: Record<string, string> = {
  unknown_item: msg("item not recognised"),
  duplicate: msg("item written twice"),
  required: msg("no quantity"),
  format: msg("not a valid number"),
  decimals: msg("too many decimal places"),
  whole: msg("whole numbers only"),
  min: msg("must be more than 0"),
  zero: msg("must be more than 0"),
  max: msg("too large"),
  over_max: msg("too large"),
  box_not_found: msg("box not found"),
  touching: msg("digits touching"),
  low_confidence: msg("not clear"),
  decimal_point: msg("decimal point not clear"),
  ai: msg("read with AI"),
};

/** `tr` and `lang` come from useI18n(). */
export function ocrReason(code: string, lang: string, tr: (s: string) => string): string {
  if (lang === "en") return code;
  const text = REASON_TEXT[code];
  return text ? tr(text) : code;
}
