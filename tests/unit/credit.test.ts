import { describe, expect, it } from "vitest";
import { remindToday } from "@/modules/billing/client";
import { billLateness, creditScore } from "@/modules/payments/client";

const today = "2026-12-20";
const s = { everyDays: 3, maxCount: null };

describe("reminders", () => {
  const bill = { dueDate: "2026-12-15", promisedOn: null, reminderCount: 0, lastRemindedOn: null };
  it("start on the due date when no day was promised, then every 3 days", () => {
    expect(remindToday({ ...bill, dueDate: "2026-12-21" }, s, today)).toBe(false);
    expect(remindToday(bill, s, today)).toBe(true);
    expect(remindToday({ ...bill, lastRemindedOn: "2026-12-18" }, s, today)).toBe(false);
    expect(remindToday({ ...bill, lastRemindedOn: "2026-12-17" }, s, today)).toBe(true);
  });
  it("wait for a promised day, ask on it, then every 3 days", () => {
    expect(remindToday({ ...bill, promisedOn: "2026-12-22", lastRemindedOn: "2026-12-16" }, s, today)).toBe(false);
    expect(remindToday({ ...bill, promisedOn: "2026-12-20", lastRemindedOn: "2026-12-19" }, s, today)).toBe(true);
    // asked on the promised 17th: next on the 20th
    expect(remindToday({ ...bill, promisedOn: "2026-12-17", lastRemindedOn: "2026-12-17" }, s, "2026-12-19")).toBe(false);
    expect(remindToday({ ...bill, promisedOn: "2026-12-17", lastRemindedOn: "2026-12-17" }, s, "2026-12-20")).toBe(true);
    expect(remindToday({ ...bill, promisedOn: "2026-12-16", lastRemindedOn: "2026-12-17" }, s, today)).toBe(true);
  });
  it("a promise earlier than the due date is asked for on that day", () => {
    expect(remindToday({ ...bill, dueDate: "2026-12-30", promisedOn: "2026-12-20" }, s, today)).toBe(true);
  });
  it("stop after the maximum, if one is set", () => {
    expect(remindToday({ ...bill, reminderCount: 5 }, { everyDays: 3, maxCount: 5 }, today)).toBe(false);
  });
});

describe("lateness", () => {
  it("is late after the target and very late after twice the time they asked for", () => {
    // billed on the 1st, promised the 8th: a 7-day window; very late after the 15th
    const b = { billDate: "2026-12-01", dueDate: "2026-12-31", promisedOn: "2026-12-08" };
    expect(billLateness(b, "2026-12-08")).toBe("on_time");
    expect(billLateness(b, "2026-12-15")).toBe("late");
    expect(billLateness(b, "2026-12-16")).toBe("very_late");
  });
  it("uses the credit days when nothing was promised", () => {
    expect(billLateness({ billDate: "2026-12-01", dueDate: "2026-12-08", promisedOn: null }, "2026-12-16")).toBe("very_late");
  });
});

describe("credit score", () => {
  const paidOnTime = { billDate: "2026-11-01", dueDate: "2026-11-08", promisedOn: null, amount: 1000, balance: 0, payments: [{ paidOn: "2026-11-07", amount: 1000 }] };
  it("is new with nothing to judge", () => {
    expect(creditScore({ bills: [{ ...paidOnTime, balance: 1000, payments: [], dueDate: "2026-12-25" }], promises: [] }, today).grade).toBe("new");
  });
  it("is A for someone who pays on time and keeps promises", () => {
    const r = creditScore({ bills: [paidOnTime], promises: [{ madeOn: "2026-11-02", promisedOn: "2026-11-07", owedThen: 1000 }] }, today);
    expect(r).toMatchObject({ grade: "A", score: 100, promisesKept: 1 });
  });
  it("drops for broken promises and a very late bill", () => {
    const r = creditScore(
      {
        bills: [
          { ...paidOnTime, payments: [{ paidOn: "2026-11-20", amount: 1000 }] }, // 12 days late
          { billDate: "2026-12-01", dueDate: "2026-12-08", promisedOn: "2026-12-05", amount: 2000, balance: 2000, payments: [] },
        ],
        promises: [
          { madeOn: "2026-11-09", promisedOn: "2026-11-12", owedThen: 1000 },
          { madeOn: "2026-12-02", promisedOn: "2026-12-05", owedThen: 2000 },
        ],
      },
      today,
    );
    expect(r.now).toBe("very_late");
    expect(r.promisesBroken).toBe(2);
    expect(r.grade).toBe("D");
    expect(r.reasons[0]).toBe("a bill is very late now");
  });
  it("counts a promise half kept as half", () => {
    const r = creditScore({ bills: [{ ...paidOnTime, payments: [{ paidOn: "2026-11-07", amount: 600 }, { paidOn: "2026-11-08", amount: 400 }] }], promises: [{ madeOn: "2026-11-02", promisedOn: "2026-11-07", owedThen: 1000 }] }, today);
    expect(r.promisesPartly).toBe(1);
    expect(r.grade).toBe("B");
  });
});
