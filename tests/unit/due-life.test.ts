import { describe, expect, it } from "vitest";
import { dueLife, dueLifeText } from "@/modules/payments/client";

describe("due life", () => {
  it("counts the term and the days left", () => {
    expect(dueLife("2026-12-01", "2026-12-31", "2026-12-06")).toMatchObject({ termDays: 30, daysLeft: 25, bucket: "not_due" });
    expect(dueLife("2026-12-01", "2026-12-31", "2026-12-06").used).toBeCloseTo(5 / 30);
  });
  it("is due soon within a week, including the due day", () => {
    expect(dueLife("2026-12-01", "2026-12-10", "2026-12-03").bucket).toBe("due_soon");
    expect(dueLife("2026-12-01", "2026-12-06", "2026-12-06")).toMatchObject({ daysLeft: 0, bucket: "due_soon", used: 1 });
  });
  it("ages overdue amounts into 30-day buckets", () => {
    const at = (today: string) => dueLife("2026-01-01", "2026-01-31", today).bucket;
    expect(at("2026-02-01")).toBe("overdue_30");
    expect(at("2026-03-02")).toBe("overdue_30");
    expect(at("2026-03-03")).toBe("overdue_60");
    expect(at("2026-04-30")).toBe("overdue_90");
    expect(at("2026-05-01")).toBe("overdue_90"); // exactly 90 days late
    expect(at("2026-05-02")).toBe("overdue_90_plus");
  });
  it("handles a same-day term", () => {
    expect(dueLife("2026-12-06", "2026-12-06", "2026-12-01")).toMatchObject({ termDays: 0, used: 1 });
  });
  it("says it in words", () => {
    expect(dueLifeText(0)).toBe("Due today");
    expect(dueLifeText(1)).toBe("1 day left");
    expect(dueLifeText(-5)).toBe("5 days late");
  });
});
