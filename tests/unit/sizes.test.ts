import { describe, expect, it } from "vitest";
import { matchItem } from "@/modules/catalog/match";
import { productKey, sizedName, sizeInName, sizeLabel, withoutSize } from "@/modules/catalog/size";
import { item } from "./fixtures";

describe("pack sizes", () => {
  it("writes a size the way people say it", () => {
    expect(sizeLabel(500, "ml")).toBe("500 ml");
    expect(sizeLabel(1.5, "l")).toBe("1.5 L");
    expect(sizeLabel(1000, "g")).toBe("1000 g");
    expect(sizeLabel(null, null)).toBe("");
    expect(sizedName(" Rose water ", 500, "ml")).toBe("Rose water 500 ml");
    expect(sizedName("Samidha", null, null)).toBe("Samidha");
    expect(withoutSize("రోజ్ వాటర్ 500 ml", 500, "ml")).toBe("రోజ్ వాటర్");
  });

  it("finds a size typed into a name, before sizes existed", () => {
    expect(sizeInName("500 ml Rosewater")).toEqual({ base: "Rosewater", size: 500, unit: "ml" });
    expect(sizeInName("Rose Water 200 ml")).toEqual({ base: "Rose Water", size: 200, unit: "ml" });
    expect(sizeInName("Putta Matti 1kg")).toEqual({ base: "Putta Matti", size: 1, unit: "kg" });
    expect(sizeInName("Gangajal 1 Ltr")).toEqual({ base: "Gangajal", size: 1, unit: "l" });
    expect(sizeInName("Gangajal 2 ltrs")).toEqual({ base: "Gangajal", size: 2, unit: "l" });
    expect(sizeInName("Kumkum 50 gms")).toEqual({ base: "Kumkum", size: 50, unit: "g" });
    expect(sizeInName("Putta Matti Kg")).toBeNull(); // no amount: nothing to take out
    expect(sizeInName("Samidha")).toBeNull();
    expect(sizeInName("500 ml")).toBeNull(); // nothing left for a name
  });

  it("groups sizes under one name, any case or spacing", () => {
    expect(productKey("Rose  Water ")).toBe(productKey("rose water"));
    expect(productKey("Rosewater")).toBe(productKey("Rose Water"));
    expect(productKey("Gangajal")).not.toBe(productKey("Rose water"));
  });

  it("matches his words in any order: '500 ml rose water' is Rose water 500 ml, not the 100 ml", () => {
    const items = [item(1, "Rose water 500 ml", null, "pcs"), item(2, "Rose water 100 ml", null, "doz"), item(3, "Gangajal 100 ml", null, "doz")];
    expect(matchItem("500 ml rose water", items)?.item.id).toBe(1);
    expect(matchItem("100ml gangajal", items)?.item.id).toBe(3);
    expect(matchItem("rose water 100 ml", items)?.item.id).toBe(2);
    // a size that isn't there is not quietly swapped for another one
    expect(matchItem("rose water 200 ml", items)).toBeNull();
    expect(matchItem("rose water 1 L", items)).toBeNull();
    // the same size in other words still matches
    expect(matchItem("gangajal 1000ml", [item(9, "Gangajal 1 L", null, "pcs")])?.item.id).toBe(9);
  });
});
