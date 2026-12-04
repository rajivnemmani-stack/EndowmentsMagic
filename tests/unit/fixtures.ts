import type { ItemDTO } from "@/lib/types";

/** Compact ItemDTO builder for tests. */
export function item(id: number, name: string, nameLocal: string | null, unit: string, extra: Partial<ItemDTO> = {}): ItemDTO {
  return {
    id, name, nameLocal, unit, code: null, categoryId: null, unitId: 0,
    allowDecimal: unit !== "pcs", active: true, sortOrder: id,
    itemType: "finished_good", shelfLifeDays: null, storageId: null, ...extra,
  };
}
