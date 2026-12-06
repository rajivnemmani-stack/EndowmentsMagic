/** platform: client-safe public API (UI, types, pure helpers). */
export { rupeesInWords } from "./amount-words";
export { addDays, fyOf, isDay, periodRange, recentPeriods, todayIST } from "./dates";
export type { PeriodKind, PeriodRange } from "./dates";
export type { DomainEvent, EventContext, StockValue } from "./events";
export { formatNumber, formatRupees, q3, r2, sum2 } from "./numbers";
export { formatQty, parseQty, sanitizeQtyInput, validateQtyNumber } from "./qty";
export type { Audit, EntityDTO, OrgDTO, OrgLabels, OrgType } from "./types";
export { AuditLine } from "./ui/AuditLine";
export { formatDateTime, formatDay, formatDayShort } from "./ui/format-date";
export { inputClass, Labeled } from "./ui/form";
export { NetworkStatus } from "./ui/NetworkStatus";
export { I18nProvider, itemNames, useI18n } from "./ui/i18n";
export type { MsgKey } from "./ui/i18n";
export { ApiRejected, APPROVAL_EVENT, ENTITY_KEY, errorText, QueuedOffline, scoped, send, sentForApproval } from "./ui/net";
export { downloadFile, emailText, shareFile, textTable, toCsv, whatsappText } from "./ui/share";
export { useDraft } from "./ui/use-draft";
export { useJson } from "./ui/use-json";
export { useObjectUrl } from "./ui/use-object-url";
