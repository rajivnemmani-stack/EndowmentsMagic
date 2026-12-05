import { q3 } from "@/modules/platform/client";
/** Pure stock helpers (shared by server and screens; unit-tested). */

export interface LotBalance {
  lotId: number;
  balance: number;
  /** YYYY-MM-DD or null (never expires) */
  expiryDate: string | null;
  receivedOn: string;
}

/** 3-decimal quantities, without float drift. */

export const isExpired = (expiry: string | null, today: string) => expiry !== null && expiry < today;

/** Days left until expiry (0 = expires today), null if it never expires. */
export function daysLeft(expiry: string | null, today: string): number | null {
  if (!expiry) return null;
  const ms = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((ms(expiry) - ms(today)) / 86400_000);
}

/** "Expiring soon" = within 20% of shelf life, but at least 1 day and at most 30 days. */
export function soonWindow(shelfLifeDays: number | null): number {
  if (shelfLifeDays === null) return 0;
  return Math.min(30, Math.max(1, Math.ceil(shelfLifeDays * 0.2)));
}

/**
 * First-Expiry-First-Out: take from the lots that expire soonest (never-expiring last, then oldest
 * receipt). Expired lots on `onDate` are never used.
 */
export function allocateFEFO(lots: LotBalance[], qty: number, onDate: string) {
  const usable = lots
    // only batches that existed on that day and hadn't expired (matters for back-dated entries)
    .filter((l) => l.balance > 0 && l.receivedOn <= onDate && !isExpired(l.expiryDate, onDate))
    .sort(
      (a, b) =>
        (a.expiryDate ?? "9999-12-31").localeCompare(b.expiryDate ?? "9999-12-31") ||
        a.receivedOn.localeCompare(b.receivedOn) ||
        a.lotId - b.lotId,
    );
  const allocations: { lotId: number; qty: number }[] = [];
  let left = q3(qty);
  for (const l of usable) {
    if (left <= 0) break;
    const take = q3(Math.min(l.balance, left));
    allocations.push({ lotId: l.lotId, qty: take });
    left = q3(left - take);
  }
  return { allocations, shortage: left > 0 ? left : 0 };
}
