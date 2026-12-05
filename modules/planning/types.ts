import type { OrgDTO } from "@/modules/platform/client";
import type { UnitDTO, ItemDTO } from "@/modules/catalog/client";

export type LineSource = "manual" | "form_ocr" | "ai_ocr";

export type SheetStatus = "draft" | "submitted";

export interface LineDTO {
  itemId: number;
  qty: number;
  source: LineSource;
  confidence: number | null;
  needsReview: boolean;
  /** client-only: value before a photo read changed it (shown as "was …" until confirmed) */
  prevQty?: number;
}

export interface SheetDTO {
  id: number;
  period: string;
  status: SheetStatus;
  hasImage: boolean;
  updatedAt: string;
  submittedAt: string | null;
}

export interface SheetBundle {
  org: OrgDTO;
  units: UnitDTO[];
  /** active items + any inactive item still used on this sheet */
  items: ItemDTO[];
  sheet: SheetDTO;
  /** in display order, top first */
  lines: LineDTO[];
}
