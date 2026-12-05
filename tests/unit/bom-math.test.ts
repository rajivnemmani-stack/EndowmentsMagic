import { describe, expect, it } from "vitest";
import { grossPerBatch, perUnit, requirement } from "@/modules/bom/bom-math";

describe("BOM consumption", () => {
  const ghee = { componentId: 1, qty: 2.5, wastagePct: 2 };
  const cover = { componentId: 2, qty: 100, wastagePct: 0 };
  it("adds wastage on top of the batch quantity", () => expect(grossPerBatch(ghee)).toBeCloseTo(2.55));
  it("per unit = gross ÷ batch size", () => {
    expect(perUnit(ghee, 100)).toBeCloseTo(0.0255);
    expect(perUnit(cover, 100)).toBe(1);
  });
  it("scales to a planned quantity, rounded to 4 dp", () =>
    expect(requirement([ghee, cover], 100, 5000)).toEqual([
      { componentId: 1, qty: 127.5 },
      { componentId: 2, qty: 5000 },
    ]));
  it("invalid batch size gives NaN, never Infinity", () => expect(perUnit(ghee, 0)).toBeNaN());
});
