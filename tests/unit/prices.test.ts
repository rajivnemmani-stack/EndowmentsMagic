import { describe, expect, it } from "vitest";
import { pickPrices } from "@/modules/pricing/pick";

const std = (itemId: number, price: number, effectiveFrom: string) => ({ itemId, groupId: null, price: String(price), effectiveFrom });
const grp = (itemId: number, price: number, effectiveFrom: string) => ({ itemId, groupId: 7, price: String(price), effectiveFrom });

describe("price on a day", () => {
  it("takes the latest price on or before the day", () => {
    const rows = [std(1, 30, "2026-01-01"), std(1, 35, "2026-06-01"), std(1, 40, "2026-12-01")];
    expect(pickPrices(rows, "2026-07-15")).toEqual({ 1: 35 });
    expect(pickPrices(rows, "2026-12-01")).toEqual({ 1: 40 });
  });

  it("an old bill from before the first price takes the first price", () => {
    // price set on 13 Dec, then a bill from 6 Dec is entered
    expect(pickPrices([std(1, 30, "2026-12-13"), std(2, 84, "2026-12-13")], "2026-12-06")).toEqual({ 1: 30, 2: 84 });
    expect(pickPrices([std(1, 35, "2026-12-20"), std(1, 30, "2026-12-13")], "2026-12-06")).toEqual({ 1: 30 });
  });

  it("a group's price beats the standard one", () => {
    expect(pickPrices([std(1, 30, "2026-01-01"), grp(1, 27, "2026-03-01")], "2026-04-01")).toEqual({ 1: 27 });
    // the group's price didn't exist yet, the standard one did
    expect(pickPrices([std(1, 30, "2026-01-01"), grp(1, 27, "2026-03-01")], "2026-02-01")).toEqual({ 1: 30 });
    // nothing existed yet: whichever price came first (the group's on a tie)
    expect(pickPrices([std(1, 30, "2026-03-01"), grp(1, 27, "2026-03-01")], "2026-02-01")).toEqual({ 1: 27 });
    expect(pickPrices([std(1, 30, "2026-12-01"), grp(1, 27, "2026-12-12")], "2026-11-25")).toEqual({ 1: 30 });
    expect(pickPrices([std(1, 30, "2026-12-12"), grp(1, 27, "2026-12-01")], "2026-11-25")).toEqual({ 1: 27 });
    expect(pickPrices([std(1, 30, "2026-01-01"), std(2, 50, "2026-01-01"), grp(1, 27, "2026-01-01")], "2026-02-01")).toEqual({ 1: 27, 2: 50 });
  });
});
