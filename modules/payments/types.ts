export type DueDirection = "pay" | "receive";
export type DueStatus = "open" | "part_paid" | "settled" | "cancelled";

export interface DuePaymentDTO {
  id: number;
  paidOn: string;
  amount: number;
  cashAccount: string;
  voucherNo: string;
  instrumentRef: string | null;
  createdBy: string;
}

export interface DueDTO {
  id: number;
  direction: DueDirection;
  docNo: string;
  partyId: number;
  partyName: string;
  partyPhone: string | null;
  billNo: string | null;
  description: string;
  billDate: string;
  dueDate: string;
  amount: number;
  paid: number;
  balance: number;
  status: DueStatus;
  /** what it is for; null = goods-receipt bill already in the books */
  accountName: string | null;
  voucherNo: string | null;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  payments: DuePaymentDTO[];
}
