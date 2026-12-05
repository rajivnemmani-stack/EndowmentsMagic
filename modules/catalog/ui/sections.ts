import type { ItemType } from "../types";

/** Masters area: three item masters (same component, different type) + shared units & storage. */
export const SECTIONS = {
  "finished-goods": { label: "Finished Goods", itemType: "finished_good" as ItemType, noun: "product", hint: "What you make and sell (laddu, pulihora…). These appear on projection sheets and in daily sales." },
  prices: { label: "Prices", itemType: null, noun: "", hint: "" },
  "raw-materials": { label: "Raw Materials", itemType: "raw_material" as ItemType, noun: "raw material", hint: "Ingredients bought and used in production (besan, sugar, ghee…)." },
  "packing-materials": { label: "Packing Materials", itemType: "packing_material" as ItemType, noun: "packing material", hint: "Covers, boxes, cups and labels used to pack finished goods." },
  units: { label: "Units", itemType: null, noun: "", hint: "" },
  storage: { label: "Storage Locations", itemType: null, noun: "", hint: "" },
} as const;
export type Section = keyof typeof SECTIONS;
