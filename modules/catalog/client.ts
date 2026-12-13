/** catalog: client-safe public API (UI, types, pure helpers). */
export type { ItemDTO, ItemType, UnitDTO } from "./types";
export { ItemCombobox } from "./ui/ItemCombobox";
export type { ItemComboboxHandle } from "./ui/ItemCombobox";
export { MastersScreen } from "./ui/ItemsScreen";
export { SECTIONS } from "./ui/sections";
export type { Section } from "./ui/sections";
export { api, useMasters } from "./ui/useMasters";
export type { Masters } from "./ui/useMasters";
export { matchItem } from "./match";
export type { MasterPanels } from "./ui/ItemsScreen";
export { productKey, SIZE_UNITS, sizedName, sizeInName, sizeLabel, withoutSize } from "./size";
export type { SizeUnit } from "./size";
