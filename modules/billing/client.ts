/** billing: client-safe public API (UI, types, pure helpers). */
export { remindToday } from "./schedule";
export { billLine, billMessage, reminderMessage } from "./text";
export type { BillDTO, BillLineDTO, CustomerRowDTO, CustomerStatementDTO, ResellerSaleDTO, StockAlertDTO, TradeHomeDTO, TradeSummaryDTO } from "./types";
export { BillsScreen } from "./ui/BillsScreen";
