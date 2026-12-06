/** payments: client-safe public API (UI, pure helpers). */
export { dueLife, dueLifeText } from "./due-life";
export { PaymentsScreen } from "./ui/PaymentsScreen";
export { paymentsOverview } from "./overview";
export { billLateness, creditScore } from "./credit";
export type { CreditInput, CreditScore, Grade, Lateness } from "./credit";
