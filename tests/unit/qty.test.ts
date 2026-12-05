import { describe, expect, it } from "vitest";
import { parseQty, sanitizeQtyInput, validateQtyNumber } from "@/modules/platform/qty";

describe("parseQty", () => {
  it.each([
    ["5000", false, 5000],
    ["10000", false, 10000],
    ["120.5", true, 120.5],
    ["0.25", true, 0.25],
    ["10000.00", true, 10000],
  ])("accepts %s (decimal=%s)", (s, d, v) => expect(parseQty(s, d)).toEqual({ ok: true, value: v }));

  it.each([
    ["", true, "required"],
    ["10000.01", true, "max"],
    ["-1", true, "format"],
    ["1.234", true, "decimals"],
    ["2.5", false, "whole"],
    ["0", true, "min"],
    ["abc", true, "format"],
    [".", true, "format"],
  ])("rejects %s (decimal=%s) as %s", (s, d, err) => expect(parseQty(s, d)).toEqual({ ok: false, error: err }));
});

describe("sanitizeQtyInput", () => {
  it("strips non-digits and extra dots, caps decimals and integer digits", () => {
    expect(sanitizeQtyInput("12a3.4.56", true)).toBe("123.45");
    expect(sanitizeQtyInput("1234567", true)).toBe("12345");
    expect(sanitizeQtyInput("12.5", false)).toBe("125");
    expect(sanitizeQtyInput("-5", true)).toBe("5");
  });
});

describe("validateQtyNumber", () => {
  it("applies the same rules to numbers", () => {
    expect(validateQtyNumber(1.005, true)).toEqual({ ok: false, error: "decimals" });
    expect(validateQtyNumber(0.1 + 0.2, true)).toEqual({ ok: true, value: 0.3 }); // float noise is not a 3rd decimal
    expect(validateQtyNumber(99.99, true)).toEqual({ ok: true, value: 99.99 });
    expect(validateQtyNumber(NaN, true).ok).toBe(false);
  });
});
