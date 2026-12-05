import { describe, expect, it } from "vitest";
import { allocateFEFO, daysLeft, isExpired, soonWindow } from "@/modules/inventory/inventory-math";

const lots = [
  { lotId: 1, balance: 5, expiryDate: "2026-12-20", receivedOn: "2026-11-01" },
  { lotId: 2, balance: 4, expiryDate: "2026-12-10", receivedOn: "2026-11-20" },
  { lotId: 3, balance: 10, expiryDate: null, receivedOn: "2026-10-01" },
  { lotId: 4, balance: 50, expiryDate: "2026-12-01", receivedOn: "2026-11-01" }, // expired on 12-03
];

describe("FEFO allocation", () => {
  it("takes earliest expiry first, skips expired, never-expiring last", () => {
    expect(allocateFEFO(lots, 7, "2026-12-03")).toEqual({ allocations: [{ lotId: 2, qty: 4 }, { lotId: 1, qty: 3 }], shortage: 0 });
    expect(allocateFEFO(lots, 12, "2026-12-03").allocations.at(-1)).toEqual({ lotId: 3, qty: 3 });
  });
  it("reports the shortage instead of going negative", () =>
    expect(allocateFEFO(lots, 20.5, "2026-12-03")).toMatchObject({ shortage: 1.5 }));
  it("no float drift", () =>
    expect(allocateFEFO([{ lotId: 1, balance: 0.1, expiryDate: null, receivedOn: "2026-01-01" }, { lotId: 2, balance: 0.2, expiryDate: null, receivedOn: "2026-01-02" }], 0.3, "2026-12-03").shortage).toBe(0));
});

describe("expiry", () => {
  it("expires the day after the expiry date", () => {
    expect(isExpired("2026-12-03", "2026-12-03")).toBe(false);
    expect(isExpired("2026-12-02", "2026-12-03")).toBe(true);
    expect(daysLeft("2026-12-05", "2026-12-03")).toBe(2);
  });
  it("soon window scales with shelf life", () => {
    expect(soonWindow(1)).toBe(1);
    expect(soonWindow(15)).toBe(3);
    expect(soonWindow(365)).toBe(30);
  });
});

describe("FEFO on a back-dated day", () => {
  it("never takes from a batch made after that day", () => {
    const lots = [
      { lotId: 1, itemId: 1, lotNo: "A", receivedOn: "2026-12-01", expiryDate: "2026-12-20", balance: 5 },
      { lotId: 2, itemId: 1, lotNo: "B", receivedOn: "2026-12-04", expiryDate: "2026-12-09", balance: 50 },
    ];
    const r = allocateFEFO(lots, 10, "2026-12-03");
    expect(r.allocations).toEqual([{ lotId: 1, qty: 5 }]);
    expect(r.shortage).toBe(5);
    expect(allocateFEFO(lots, 10, "2026-12-04").allocations[0].lotId).toBe(2); // earliest expiry first once both exist
  });
});
