import { describe, expect, it } from "vitest";
import { addDays, daysBetween, periodKeyFor, periodRange, recentPeriods, todayIST } from "@/modules/platform/dates";

describe("business dates", () => {
  it("today is in India time", () => {
    expect(todayIST(new Date("2026-12-03T19:00:00Z"))).toBe("2026-12-04"); // 00:30 IST
    expect(todayIST(new Date("2026-12-03T18:00:00Z"))).toBe("2026-12-03");
  });
  it("adds days across months and leap years", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 15)).toBe("2027-01-15");
    expect(daysBetween("2026-12-03", "2026-12-18")).toBe(15);
  });
});

describe("Indian financial-year periods", () => {
  it("quarters run Apr–Jun … Jan–Mar", () => {
    expect(periodKeyFor("quarter", "2026-04-01")).toBe("FY2026-Q1");
    expect(periodKeyFor("quarter", "2026-12-03")).toBe("FY2026-Q3");
    expect(periodKeyFor("quarter", "2027-02-10")).toBe("FY2026-Q4");
    expect(periodKeyFor("year", "2027-03-31")).toBe("FY2026");
  });
  it("ranges", () => {
    expect(periodRange("quarter", "FY2026-Q4")).toMatchObject({ from: "2027-01-01", to: "2027-03-31", months: ["2027-01", "2027-02", "2027-03"] });
    expect(periodRange("year", "FY2026")).toMatchObject({ from: "2026-04-01", to: "2027-03-31" });
    expect(periodRange("year", "FY2026")!.months).toHaveLength(12);
    expect(periodRange("month", "2028-02")!.to).toBe("2028-02-29");
    expect(periodRange("month", "2028-13")).toBeNull();
  });
  it("recent periods walk backwards", () =>
    expect(recentPeriods("quarter", "2026-12-03", 3).map((p) => p.key)).toEqual(["FY2026-Q3", "FY2026-Q2", "FY2026-Q1"]));
});
