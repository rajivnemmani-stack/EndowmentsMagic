import "server-only";
import { ApiError } from "./errors";

/**
 * Fixed-window counter per key (e.g. sign-in attempts per network address), in this process's
 * memory. Bounded: at most MAX_KEYS entries; expired ones are swept, the oldest evicted. For several
 * server instances use a shared store (Redis) — per-account lockout in the database still applies.
 */
const MAX_KEYS = 10_000;
const hits = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  if (hits.size >= MAX_KEYS) {
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    if (hits.size >= MAX_KEYS) hits.delete(hits.keys().next().value!);
  }
  const h = hits.get(key);
  if (!h || h.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (++h.count > limit) throw new ApiError(429, "rate_limited", `Too many attempts. Wait ${Math.ceil((h.resetAt - now) / 60_000)} minute(s) and try again.`);
}

/** The caller's address as the proxy reports it (first hop), else "local". */
export function clientAddress(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}
