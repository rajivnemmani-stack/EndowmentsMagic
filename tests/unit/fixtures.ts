import type { ItemDTO } from "@/modules/catalog/types";

/** Compact ItemDTO builder for tests. */
export function item(id: number, name: string, nameLocal: string | null, unit: string, extra: Partial<ItemDTO> = {}): ItemDTO {
  return {
    id, name, nameLocal, baseName: name, size: null, sizeUnit: null, unit, code: null, categoryId: null, unitId: 0,
    allowDecimal: unit !== "pcs", active: true, sortOrder: id,
    itemType: "finished_good", shelfLifeDays: null, storageId: null, purchasePrice: null, preferredSupplierId: null, updatedBy: "system", updatedAt: "2026-04-01T00:00:00.000Z", ...extra,
  };
}
