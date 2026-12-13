type Row = { itemId: number; groupId: number | null; price: string; effectiveFrom: string };

/**
 * Price of each product on `day`: the latest revision on or before it, a group's own beating the
 * standard one. A day before any price existed (an old bill entered after the price was set) takes
 * the first price instead, so past bills fill in. Callers pass only revisions in force by today,
 * so a price that starts in the future never reaches a past day.
 */
export function pickPrices(rows: Row[], day: string): Record<number, number> {
  const best = new Map<string, Row>();
  for (const r of [...rows].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))) {
    const k = `${r.itemId}:${r.groupId === null ? "s" : "g"}`;
    if (!best.has(k) || r.effectiveFrom <= day) best.set(k, r);
  }
  const out: Record<number, number> = {};
  const ids = new Set(rows.map((r) => r.itemId));
  for (const id of ids) {
    const g = best.get(`${id}:g`);
    const s = best.get(`${id}:s`);
    const live = (r?: Row) => r !== undefined && r.effectiveFrom <= day;
    // nothing yet on that day: the price that came first (the group's on a tie)
    const first = g && s ? (s.effectiveFrom < g.effectiveFrom ? s : g) : (g ?? s);
    const pick = live(g) ? g : live(s) ? s : first;
    if (pick) out[id] = Number(pick.price);
  }
  return out;
}
