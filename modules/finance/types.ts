import type { AccountType } from "./chart-of-accounts";

/** Finance data shapes shared by server and screens. */

export type VoucherType = "receipt" | "payment" | "contra" | "journal" | "sales" | "purchase";

export interface AccountDTO {
  id: number;
  code: string;
  name: string;
  nameLocal: string | null;
  type: AccountType;
  group: string;
  isCash: boolean;
  systemKey: string | null;
  active: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface VoucherDTO {
  id: number;
  voucherNo: string;
  type: VoucherType;
  date: string;
  narration: string;
  source: string;
  sourceRef: string | null;
  partyName: string | null;
  partyPan: string | null;
  instrumentRef: string | null;
  reversesId: number | null;
  reversedById: number | null;
  createdBy: string;
  createdAt: string;
  lines: { accountId: number; code: string; account: string; debit: number; credit: number; supplier: string | null; note: string | null }[];
  total: number;
}

type ReportKind = "tb" | "ie" | "rp" | "bs" | "ledger" | "vendors" | "daybook";
export interface Line { code: string; name: string; group: string; type: AccountType; values: number[]; total: number }
export interface Section { title: string; lines: Line[]; values: number[]; total: number }
export interface Statement {
  kind: ReportKind;
  title: string;
  period: string;
  entities: { id: number; name: string }[];
  sections: Section[];
  /** bottom lines, e.g. "Surplus for the period", "Closing cash & bank" */
  footer: { label: string; values: number[]; total: number; emphasis?: boolean }[];
  /** trial balance / balance sheet checks */
  balanced?: boolean;
}

/** One payment out of cash / bank, as the shop owner sees it. */
export interface SpendEntryDTO {
  id: number;
  voucherNo: string;
  date: string;
  /** paid this vendor; else `category` is the running cost (account code) */
  vendor: string | null;
  category: string | null;
  amount: number;
  paidBy: "cash" | "online";
  note: string | null;
  /** paid on the spot when the stock was bought (follows that entry; not undone here) */
  fromStock: boolean;
  canUndo: boolean;
  cancelled: boolean;
}

export interface SpendDTO {
  from: string;
  to: string;
  entries: SpendEntryDTO[];
  /** bottles, transport, rent…: these come off the profit */
  runningCosts: number;
  /** settling what was bought (the goods' cost is counted when they are sold) */
  paidToVendors: number;
  /** still owed to each vendor today */
  owed: { supplierId: number; name: string; owed: number }[];
}
