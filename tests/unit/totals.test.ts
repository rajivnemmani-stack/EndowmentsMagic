import { describe, expect, it } from "vitest";
import { computeTotals, nextPeriod } from "@/modules/planning/totals";
import { item } from "@/tests/unit/fixtures";
import type { ItemDTO } from "@/modules/catalog/types";
import type { LineDTO } from "@/modules/planning/types";

const items: ItemDTO[] = [
  item(1, "Laddu", "లడ్డు", "pcs"),
  item(2, "Vada", "వడ", "pcs"),
  item(3, "Pulihora", "పులిహోర", "kg"),
  item(4, "Kesari", "కేసరి", "kg"),
];
const byId = new Map(items.map((i) => [i.id, i]));
const line = (itemId: number, qty: number, needsReview = false): LineDTO => ({ itemId, qty, source: "manual", confidence: null, needsReview });

describe("computeTotals", () => {
  it("sums per unit, never across units, without float drift", () => {
    const t = computeTotals([line(1, 5000), line(2, 800, true), line(3, 0.1), line(4, 0.2)], byId);
    expect(t.count).toBe(4);
    expect(t.byUnit).toEqual([
      { unit: "pcs", total: 5800, allowDecimal: false },
      { unit: "kg", total: 0.3, allowDecimal: true },
    ]);
    expect(t.reviewCount).toBe(1);
  });
  it("handles empty", () => expect(computeTotals([], byId)).toEqual({ count: 0, byUnit: [], reviewCount: 0 }));
});

describe("nextPeriod", () => {
  it("rolls over the year", () => {
    expect(nextPeriod(new Date(2026, 11, 3))).toBe("2027-01");
    expect(nextPeriod(new Date(2027, 0, 31))).toBe("2027-02");
  });
});
