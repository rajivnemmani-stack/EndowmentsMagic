export type BomStatus = "draft" | "active" | "archived";

export interface BomLineDTO {
  /** raw or packing material; qty is in its unit */
  componentId: number;
  /** per batch */
  qty: number;
  /** extra % expected to be lost */
  wastagePct: number;
  notes: string | null;
}

export interface BomDTO {
  id: number;
  itemId: number;
  version: number;
  status: BomStatus;
  /** batch size, in the product's unit */
  outputQty: number;
  notes: string | null;
  createdBy: string;
  activatedBy: string | null;
  activatedAt: string | null;
  updatedAt: string;
  /** production runs that used this version: if any, it can't be deleted (history) */
  productionRuns: number;
  lines: BomLineDTO[];
}

/** One row per finished good on the BOM screen's list. */
export interface BomSummaryDTO {
  itemId: number;
  activeVersion: number | null;
  hasDraft: boolean;
  componentCount: number;
}
