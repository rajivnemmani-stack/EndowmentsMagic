import { describe, expect, it } from "vitest";
import { matchItem, searchItems } from "@/modules/catalog/match";
import { item } from "@/tests/unit/fixtures";
import type { ItemDTO } from "@/modules/catalog/types";

const items: ItemDTO[] = [
  item(1, "Laddu", "లడ్డు", "pcs"),
  item(5, "Pulihora", "పులిహోర", "kg"),
  item(7, "Daddojanam", "దద్దోజనం", "kg"),
];

describe("matchItem", () => {
  it("matches item codes", () => {
    const withCode = [...items, item(9, "Sugar 1kg pack", null, "pcs", { code: "SUG-1" })];
    expect(searchItems("sug-1", withCode)[0].id).toBe(9);
  });
  it.each([
    ["laddoo", 1],
    ["LADDU", 1],
    ["లడ్డు", 1],
    ["Pulihara", 5],
    ["puliyogare", 5],
    ["dadhojanam", 7],
  ])("%s → item %i", (text, id) => expect(matchItem(text, items, 0.6)?.item.id).toBe(id));
  it("returns null for unrelated text", () => expect(matchItem("Total", items)).toBeNull());
});

describe("searchItems", () => {
  it("matches English prefix, Telugu, and fuzzy", () => {
    expect(searchItems("pul", items)[0].id).toBe(5);
    expect(searchItems("లడ్", items)[0].id).toBe(1);
    expect(searchItems("ladoo", items)[0].id).toBe(1);
    expect(searchItems("", items)).toHaveLength(3);
  });
});
