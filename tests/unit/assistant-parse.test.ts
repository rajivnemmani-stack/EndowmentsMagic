import { describe, expect, it } from "vitest";
import { bestName, parseCustomer, parseItemLine, parseOwner, promiseDate } from "@/modules/assistant/parse";

// 2026-12-06 is a Sunday
const today = "2026-12-06";

describe("item lines as the trader writes them", () => {
  it.each([
    ["10 doz Rosewater 84*10=840", { text: "Rosewater", qty: 10, rate: 84 }],
    ["Goupanchakam 84*10=840", { text: "Goupanchakam", qty: 10, rate: 84 }],
    ["gangajal 84 x 10", { text: "gangajal", qty: 10, rate: 84 }],
    ["10 rosewater @84", { text: "rosewater", qty: 10, rate: 84 }],
    ["5 doz gangajal", { text: "gangajal", qty: 5, rate: null }],
    ["rosewater 12 doz", { text: "rosewater", qty: 12, rate: null }],
  ])("%s", (line, want) => expect(parseItemLine(line)).toEqual(want));
  it("refuses what is not an item line", () => {
    expect(parseItemLine("Please make payment")).toBeNull();
  });
});

describe("owner commands", () => {
  it("reads a bill in his WhatsApp format", () => {
    const c = parseOwner("Ramesh\n10 doz Goupanchakam 84*10=840\n10 doz Gangajal 84*10=840\n10 doz Rosewater 84*10=840\nTotal 2520 rs\n3000 + 2520 = 5520 rs\nPlease make payment");
    expect(c).toEqual({ kind: "bill", who: "Ramesh", lines: [{ text: "Goupanchakam", qty: 10, rate: 84 }, { text: "Gangajal", qty: 10, rate: 84 }, { text: "Rosewater", qty: 10, rate: 84 }] });
  });
  it("reads a one-line bill", () => {
    expect(parseOwner("bill Ramesh: 10 rosewater, 5 gangajal @90")).toEqual({ kind: "bill", who: "Ramesh", lines: [{ text: "rosewater", qty: 10, rate: null }, { text: "gangajal", qty: 5, rate: 90 }] });
  });
  it.each([
    ["paid Ramesh 2000", { kind: "payment", who: "Ramesh", amount: 2000 }],
    ["Ramesh paid 2000", { kind: "payment", who: "Ramesh", amount: 2000 }],
    ["received 1500 from Sri Sai Stores", { kind: "payment", who: "Sri Sai Stores", amount: 1500 }],
    ["received payment from Ramesh", { kind: "payment", who: "Ramesh", amount: null }],
    ["Ramesh paid full", { kind: "payment", who: "Ramesh", amount: null }],
    ["received part payment 1500 from Ramesh", { kind: "payment", who: "Ramesh", amount: 1500 }],
    ["Ramesh paid part 1500", { kind: "payment", who: "Ramesh", amount: 1500 }],
    ["paid Ramesh ₹2000", { kind: "payment", who: "Ramesh", amount: 2000 }],
    ["Ramesh will pay tuesday", { kind: "promise", who: "Ramesh", on: "2026-12-08" }],
    ["Sri Sai Temple Counter 15th", { kind: "promise", who: "Sri Sai Temple Counter", on: "2026-12-15" }],
    ["promise Ramesh repu", { kind: "promise", who: "Ramesh", on: "2026-12-07" }],
    ["Ramesh said by 20/12", { kind: "promise", who: "Ramesh", on: "2026-12-20" }],
    ["YES", { kind: "yes" }],
    ["no", { kind: "no" }],
    ["dues", { kind: "dues", who: null }],
    ["Ramesh dues", { kind: "dues", who: "Ramesh" }],
    ["stock", { kind: "stock" }],
    ["profit", { kind: "summary", period: "month" }],
    ["today", { kind: "summary", period: "today" }],
    ["how are you", { kind: "unknown" }],
  ])("%s", (m, want) => expect(parseOwner(m, today)).toEqual(want));
});

describe("promise dates", () => {
  it.each([
    ["Ok anna tuesday", "2026-12-08"],
    ["will pay sunday", "2026-12-13"],
    ["tomorrow", "2026-12-07"],
    ["repu istha anna", "2026-12-07"],
    ["ellundi", "2026-12-08"],
    ["next week", "2026-12-07"],
    ["by 15th", "2026-12-15"],
    ["on 2nd", "2027-01-02"],
    ["15/1", "2027-01-15"],
    ["month end", "2026-12-31"],
    ["ok", null],
  ])("%s", (m, want) => expect(promiseDate(m, today)).toBe(want));
});

describe("customer messages", () => {
  it("ignores business auto-replies", () => {
    expect(parseCustomer("Thank you for contacting Sri Sai Stores. We will get back to you soon.", today, false).kind).toBe("auto_reply");
  });
  it("remembers a promise", () => {
    expect(parseCustomer("Ok anna tuesday", today, false)).toEqual({ kind: "promise", on: "2026-12-08" });
  });
  it("notices a payment claim", () => {
    expect(parseCustomer("sent 2000 on gpay", today, false).kind).toBe("paid_claim");
    expect(parseCustomer("will pay tomorrow", today, false).kind).toBe("promise");
  });
  it("does not let a customer switch reminders off: STOP goes to the owner", () => expect(parseCustomer("STOP", today, false).kind).toBe("other"));
  it("reads a reseller's sale", () => {
    expect(parseCustomer("sold 5 doz rosewater to Lakshmi Stores, Guntur @90", today, true)).toEqual({ kind: "reseller_sale", sale: { qty: 5, text: "rosewater", buyer: "Lakshmi Stores", place: "Guntur", rate: 90 } });
  });
});

describe("customer names", () => {
  const list = [{ name: "Ramesh Pooja Traders" }, { name: "Sri Sai Stores" }, { name: "Sri Lakshmi Agencies" }];
  it("finds by first word", () => expect(bestName("ramesh", list).match?.name).toBe("Ramesh Pooja Traders"));
  it("asks when unsure", () => {
    const r = bestName("sri", list);
    expect(r.match).toBeNull();
    expect(r.candidates).toHaveLength(2);
  });
});
