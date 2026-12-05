import "server-only";
import { z } from "zod";
import { isDay, todayIST } from "./dates";
import { ApiError } from "./errors";

/**
 * Shared input rules (one definition each, reused by every module's zod schemas).
 * Optional text: trimmed; empty → null.
 */
export const requiredText = (max: number, message = "Required") => z.string().trim().min(1, message).max(max);
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const day = z.string().refine(isDay, "Use YYYY-MM-DD");
export const stockQty = z.number().positive("Quantity must be more than 0").max(10_000_000);
export const rate = z.number().min(0).max(10_000_000).nullable().default(null);
export const amount = z.number().positive("Enter an amount").max(1e11);

export const phone = optionalText(20).refine((v) => !v || /^[+\d][\d\s-]{6,19}$/.test(v), "Enter a valid mobile number");
export const email = optionalText(120).refine((v) => !v || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email");
/** Indian PAN, upper-cased, e.g. ABCDE1234F */
export const pan = optionalText(10)
  .transform((v) => (v ? v.toUpperCase() : null))
  .refine((v) => !v || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), "PAN looks wrong (e.g. ABCDE1234F)");

/** Business dates can't be in the future (IST). */
export function assertNotFuture(date: string): void {
  if (date > todayIST()) throw new ApiError(422, "future_date", "The date can't be in the future");
}

/**
 * Optional image address: https://… or a path on this site (/logo.svg). No quotes, brackets or
 * spaces, so it can't break out of an <img src> or a CSS url(…); no javascript:/data: URLs.
 */
export const imageUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || /^(https:\/\/[^\s"'()<>\\]+|\/(?![/\\])[^\s"'()<>\\]*)$/.test(v), "Use an https:// address or a path like /logo.svg")
  .nullish()
  .transform((v) => v || null);
