import { describe, expect, it } from "vitest";
import { paymentsOverview } from "@/modules/payments/client";

type D = Parameters<typeof paymentsOverview>[0][number];
const due = (o: Partial<D>): D => ({
  id: 1, direction: "receive", docNo: "DR-1", partyId: 1, partyName: "A", partyPhone: null, billNo: null, description: "x",
  billDate: "2026-11-01", dueDate: "2026-12-31", amount: 100, paid: 0, balance: 100, status: "open", sourceRef: null, promisedOn: null, reminderCount: 0, lastRemindedAt: null, accountName: null, voucherNo: null,
  createdBy: "u", createdAt: "", updatedBy: "u", updatedAt: "", payments: [], ...o,
});

describe("payments overview", () => {
  const today = "2026-12-06";
  const o = paymentsOverview([
    due({ id: 1, balance: 1000, dueDate: "2026-11-20" }), // 16 days late
    due({ id: 2, balance: 500, dueDate: "2026-12-08" }), // due this week
    due({ id: 3, partyId: 2, partyName: "B", balance: 300, dueDate: "2026-09-01" }), // 96 days late
    due({ id: 4, direction: "pay", partyName: "V", balance: 700, dueDate: "2026-12-20" }),
    due({ id: 5, balance: 0, paid: 100, status: "settled", dueDate: "2026-10-01" }), // ignored
    due({ id: 6, status: "cancelled", balance: 0, dueDate: "2026-10-01" }), // ignored
  ], today);

  it("totals both ways and the net position", () => {
    expect(o.outstanding).toEqual({ receive: 1800, pay: 700 });
    expect(o.overdue).toEqual({ receive: 1300, pay: 0 });
    expect(o.overdueCount).toEqual({ receive: 2, pay: 0 });
    expect(o.dueThisWeek).toEqual({ receive: 500, pay: 0 });
    expect(o.net).toBe(1100);
  });
  it("ages balances and spreads the coming weeks", () => {
    const by = Object.fromEntries(o.aging.map((a) => [a.key, a.receive]));
    expect(by).toMatchObject({ overdue_30: 1000, due_soon: 500, overdue_90_plus: 300 });
    expect(o.weeks[0]).toMatchObject({ receive: 500, pay: 0 });
    expect(o.weeks[2]).toMatchObject({ pay: 700 });
  });
  it("ranks parties by overdue and lists the latest first", () => {
    expect(o.parties[0]).toMatchObject({ partyName: "A", overdue: 1000, outstanding: 1500, maxDaysLate: 16, nextDueDate: "2026-12-08" });
    expect(o.late.map((d) => [d.id, d.daysLate])).toEqual([[3, 96], [1, 16]]);
  });
});
