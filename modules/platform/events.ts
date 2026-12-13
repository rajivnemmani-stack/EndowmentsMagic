/**
 * Business events: facts an operation publishes so other modules can react without the operation
 * knowing them (e.g. the books). Payloads carry everything a subscriber needs, so subscribers
 * never read the publisher's tables. Values are in rupees; a stock value is positive when stock
 * went out and negative when it came back.
 */
export type DomainEvent =
  | { type: "sales.day_closed"; date: string; ref: string; amount: number }
  | { type: "sales.day_reopened"; ref: string }
  | {
      type: "procurement.goods_received";
      date: string;
      ref: string;
      /** paid: settled on the spot (cash / online); absent or null = on credit, owed to the vendor */
      from: { kind: "vendor"; supplierId: number; name: string; paid?: "cash" | "online" | null } | { kind: "donor"; name: string };
      value: StockValue;
    }
  /** stock that was already there when the business started using the app, at what it cost */
  | { type: "inventory.opening_stock"; date: string; ref: string; value: StockValue }
  /** an opening stock entered by mistake was taken back (before any of it was used) */
  | { type: "inventory.opening_stock_undone"; ref: string }
  | { type: "inventory.materials_out"; date: string; ref: string; reason: "production" | "issue" | "sale" | "expiry" | "count"; value: StockValue }
  /** goods sold to a customer on credit: the customer owes `amount` */
  | { type: "billing.bill_posted"; date: string; ref: string; clientId: number; clientName: string; amount: number }
  | { type: "billing.bill_cancelled"; ref: string };

/** Value split by the stock account it belongs to. */
export interface StockValue {
  raw: number;
  packing: number;
  /** finished goods that carry a cost (bought for resale) */
  goods: number;
}

/** Who caused the event, in which entity. */
export interface EventContext {
  orgId: number;
  username: string;
}
