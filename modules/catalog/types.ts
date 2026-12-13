import type { Audit } from "@/modules/platform/client";
import type { SizeUnit } from "./size";

export type ItemType = "finished_good" | "raw_material" | "packing_material";

export interface UnitDTO extends Audit {
  id: number;
  code: string;
  name: string;
  nameLocal: string | null;
  allowDecimal: boolean;
  active: boolean;
}

export interface StorageDTO extends Audit {
  id: number;
  code: string;
  name: string;
  nameLocal: string | null;
  condition: string | null;
  active: boolean;
}

export interface CategoryDTO extends Audit {
  id: number;
  itemType: ItemType;
  name: string;
  nameLocal: string | null;
  sortOrder: number;
}

export interface ItemDTO extends Audit {
  id: number;
  itemType: ItemType;
  code: string | null;
  /** with the size, "Rose water 500 ml" */
  name: string;
  nameLocal: string | null;
  /** the product, "Rose water"; sizes of one product share it (the name when it has no size) */
  baseName: string;
  /** pack size, 500 ml; null = one size */
  size: number | null;
  sizeUnit: SizeUnit | null;
  categoryId: number | null;
  unitId: number;
  /** unit code, e.g. "pcs" (denormalised for grids/forms) */
  unit: string;
  /** from the unit: whole numbers only when false */
  allowDecimal: boolean;
  active: boolean;
  sortOrder: number;
  /** days fit for use/sale; null = not tracked */
  shelfLifeDays: number | null;
  storageId: number | null;
  /** finished goods: selling price per unit */
  /** materials: usual purchase price per unit and supplier */
  purchasePrice: number | null;
  preferredSupplierId: number | null;
}
