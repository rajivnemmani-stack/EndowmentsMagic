export type MoveType = "receipt" | "production" | "consumption" | "issue" | "adjustment" | "expiry_writeoff";

/** One line per item on the stock screen (all quantities in the item's unit). */
export interface StockRowDTO {
  itemId: number;
  /** usable stock (not expired) */
  onHand: number;
  /** part of onHand that expires within the item's "soon" window */
  expiringSoon: number;
  expired: number;
  lotCount: number;
  nextExpiry: string | null;
  /** what the usable stock cost (each batch at its own cost); null = not shown to this person */
  value: number | null;
}

export interface LotDTO {
  lotId: number;
  itemId: number;
  lotNo: string;
  storageId: number | null;
  receivedOn: string;
  expiryDate: string | null;
  balance: number;
}

export interface MoveDTO {
  id: number;
  date: string;
  type: MoveType;
  itemId: number;
  lotNo: string;
  qty: number;
  docNo: string;
  note: string | null;
  createdBy: string;
}

export interface ProductionPlanDTO {
  itemId: number;
  qty: number;
  bom: { id: number; version: number; outputQty: number } | null;
  lines: { componentId: number; required: number; available: number; shortage: number }[];
  ok: boolean;
}
