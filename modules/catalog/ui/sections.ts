import { msg } from "@/modules/platform/client";
import type { ItemType } from "../types";

/** Masters area: three item masters (same component, different type) + shared units & storage. Texts go through tr() where shown. */
export const SECTIONS = {
  "finished-goods": { label: msg("Finished Goods"), itemType: "finished_good" as ItemType, noun: "product", newLabel: msg("New product"), editLabel: msg("Edit product"), emptyLabel: msg("No products yet."), hint: msg("What you make and sell (laddu, pulihora…). These appear on projection sheets and in daily sales.") },
  prices: { label: msg("Prices"), itemType: null, noun: "", newLabel: "", editLabel: "", emptyLabel: "", hint: "" },
  "raw-materials": { label: msg("Raw Materials"), itemType: "raw_material" as ItemType, noun: "raw material", newLabel: msg("New raw material"), editLabel: msg("Edit raw material"), emptyLabel: msg("No raw materials yet."), hint: msg("Ingredients bought and used in production (besan, sugar, ghee…).") },
  "packing-materials": { label: msg("Packing Materials"), itemType: "packing_material" as ItemType, noun: "packing material", newLabel: msg("New packing material"), editLabel: msg("Edit packing material"), emptyLabel: msg("No packing materials yet."), hint: msg("Covers, boxes, cups and labels used to pack finished goods.") },
  units: { label: msg("Units"), itemType: null, noun: "", newLabel: "", editLabel: "", emptyLabel: "", hint: "" },
  storage: { label: msg("Storage Locations"), itemType: null, noun: "", newLabel: "", editLabel: "", emptyLabel: "", hint: "" },
} as const;
export type Section = keyof typeof SECTIONS;
/** The sections a trading business sees (the rest are a temple's: materials, units, storage). */
export const TRADE_SECTIONS: Section[] = ["finished-goods", "prices"];
