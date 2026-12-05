import type { Audit } from "@/modules/platform/client";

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
  name: string;
  nameLocal: string | null;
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
  salePrice: number | null;
  /** materials: usual purchase price per unit and supplier */
  purchasePrice: number | null;
  preferredSupplierId: number | null;
}
