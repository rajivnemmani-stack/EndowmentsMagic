import type { ClientDTO } from "@/modules/parties/client";
import type { CreditScore } from "@/modules/payments/client";

export interface BillLineDTO {
  itemId: number;
  name: string;
  unit: string;
  qty: number;
  rate: number;
  /** the customer's list price when billed (null = none set) */
  listRate: number | null;
  amount: number;
}

export interface BillDTO {
  id: number;
  docNo: string;
  clientId: number;
  clientName: string;
  clientPhone: string | null;
  billDate: string;
  dueDate: string;
  total: number;
  status: "posted" | "cancelled";
  notes: string | null;
  source: string;
  received: number;
  /** the part of received that came out of the customer's advance */
  fromAdvance: number;
  balance: number;
  dueId: number | null;
  promisedOn: string | null;
  createdBy: string;
  createdAt: string;
  cancelledBy: string | null;
  cancelReason: string | null;
  lines: BillLineDTO[];
}

export interface OpenDue {
  dueId: number;
  billNo: string;
  /** what they owed before the app, not a bill */
  old: boolean;
  billDate: string;
  dueDate: string;
  amount: number;
  paid: number;
  /** the part of paid that came out of their advance */
  fromAdvance: number;
  balance: number;
  promisedOn: string | null;
  description: string;
}

export interface CustomerStatementDTO {
  client: { id: number; name: string; phone: string | null; groupId: number | null; isReseller: boolean; creditDays: number };
  billed: number;
  received: number;
  /** what they owe; below zero = they paid ahead (see advance) */
  balance: number;
  /** what is left of the money they paid ahead, for their next bills */
  advance: number;
  /** oldest first */
  open: OpenDue[];
  /** old balances their advance paid in full (so they can still be undone) */
  oldPaidAhead: OpenDue[];
  payments: { paidOn: string; amount: number; billNo: string; old: boolean; voucherNo: string; /** money kept as their advance (billNo is its ADV- number); undoable while no bill used it */ advance: { id: number; undoable: boolean } | null }[];
}

export interface ResellerSaleDTO {
  id: number;
  resellerId: number;
  resellerName: string;
  soldOn: string;
  buyerName: string;
  place: string | null;
  itemId: number | null;
  itemName: string;
  qty: number;
  rate: number | null;
  amount: number | null;
  source: string;
  createdBy: string;
}

export interface TradeSummaryDTO {
  from: string;
  to: string;
  sales: number;
  costOfGoods: number;
  grossProfit: number;
  /** everything else spent (rent, travel…) */
  expenses: number;
  profit: number;
  received: number;
  billCount: number;
  toReceive: number;
  overdue: number;
  /** goods for sale on hand, at cost */
  stockValue: number;
  /** who owes, most first */
  customers: { clientId: number; name: string; balance: number; overdue: number; promisedOn: string | null }[];
}

/** A product running out: none left, or less than two weeks at the last 30 days' pace. */
export interface StockAlertDTO {
  itemId: number;
  name: string;
  unit: string;
  onHand: number;
  soldLast30: number;
  /** days it lasts at that pace; 0 = none left; null = nothing sold lately */
  daysLeft: number | null;
}

export interface TradeHomeDTO {
  today: TradeSummaryDTO;
  month: TradeSummaryDTO;
  lowStock: StockAlertDTO[];
  /** false: cost, profit and stock value are left out (zero) for this person */
  seesProfit: boolean;
  /** what is still owed to vendors for stock bought on credit (0 when not shown) */
  owedToVendors: number;
}

/** A customer with what they owe today. */
export interface CustomerRowDTO extends ClientDTO {
  balance: number;
  /** money they paid ahead, left for their next bills */
  advance: number;
  overdue: number;
  openBills: number;
  promisedOn: string | null;
  /** how reliably they pay (grade A-D, or new) and the worst state of their unpaid bills */
  credit: CreditScore;
}
