// ---------------- daily sales ----------------
export interface SalesLineDTO {
  itemId: number;
  qty: number;
  rate: number | null;
}

export interface SalesDayDTO {
  id: number | null;
  saleDate: string;
  status: "open" | "closed";
  docNo: string | null;
  notes: string | null;
  lines: SalesLineDTO[];
  /** a photo of the paper sheet is kept with the day */
  hasImage: boolean;
  updatedBy: string | null;
  updatedAt: string | null;
  closedBy: string | null;
  closedAt: string | null;
}

export interface SalesDaySummaryDTO {
  saleDate: string;
  status: "open" | "closed";
  qty: number;
  amount: number;
  lineCount: number;
}

export interface SalesShortageDTO {
  itemId: number;
  sold: number;
  available: number;
}
