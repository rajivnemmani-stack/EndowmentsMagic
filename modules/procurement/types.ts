export type PoStatus = "draft" | "ordered" | "partly_received" | "received" | "cancelled";

export interface PoLineDTO {
  id: number;
  itemId: number;
  qty: number;
  rate: number | null;
  receivedQty: number;
}

export interface PoDTO {
  id: number;
  poNo: string;
  supplierId: number;
  status: PoStatus;
  orderDate: string;
  expectedDate: string | null;
  notes: string | null;
  createdBy: string;
  orderedAt: string | null;
  lines: PoLineDTO[];
  receipts: { id: number; grnNo: string; receivedOn: string }[];
}

export interface GrnDTO {
  id: number;
  grnNo: string;
  poId: number | null;
  poNo: string | null;
  source: "vendor" | "donor";
  supplierId: number | null;
  donor: { name: string; phone: string | null; address: string | null; pan: string | null } | null;
  receivedOn: string;
  invoiceNo: string | null;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  lines: { itemId: number; qty: number; rate: number | null; lotNo: string; expiryDate: string | null }[];
}

/** One material on the purchase plan. */
export interface PlanRowDTO {
  itemId: number;
  /** needed for the planned production in the period */
  required: number;
  /** usable stock today */
  inStock: number;
  /** ordered but not yet received */
  onOrder: number;
  /** suggested = max(0, required − inStock − onOrder) */
  toBuy: number;
  supplierId: number | null;
  /** which products drive the need (for "why?") */
  usedFor: { itemId: number; qty: number }[];
}

export interface PurchasePlanDTO {
  period: string;
  periodLabel: string;
  /** product → planned quantity used for the plan, and where it came from */
  products: { itemId: number; qty: number; source: "projection" | "none" }[];
  missingBom: number[];
  rows: PlanRowDTO[];
}
