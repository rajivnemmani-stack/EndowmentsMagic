/**
 * "Due life" of a bill: the agreed term, how many days are left (or how late it is), and its
 * aging bucket — the standard receivables / payables aging used in follow-ups.
 */
import { msg } from "@/modules/platform/client";

export type AgeBucket = "not_due" | "due_soon" | "overdue_30" | "overdue_60" | "overdue_90" | "overdue_90_plus";

export const AGE_BUCKETS: { key: AgeBucket; label: string }[] = [
  { key: "not_due", label: msg("Not yet due") },
  { key: "due_soon", label: msg("Due in 7 days") },
  { key: "overdue_30", label: msg("1–30 days late") },
  { key: "overdue_60", label: msg("31–60 days late") },
  { key: "overdue_90", label: msg("61–90 days late") },
  { key: "overdue_90_plus", label: msg("Over 90 days late") },
];

/** days from a to b (ISO dates, whole days) */
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export interface DueLife {
  /** credit period agreed: bill date → due date */
  termDays: number;
  /** days until due (0 = due today); negative = days overdue */
  daysLeft: number;
  /** share of the term already used, 0–1 (1 = due or late) */
  used: number;
  bucket: AgeBucket;
}

export function dueLife(billDate: string, dueDate: string, today: string): DueLife {
  const termDays = days(billDate, dueDate);
  const daysLeft = days(today, dueDate);
  const late = -daysLeft;
  const bucket: AgeBucket =
    daysLeft > 7 ? "not_due" : daysLeft >= 0 ? "due_soon" : late <= 30 ? "overdue_30" : late <= 60 ? "overdue_60" : late <= 90 ? "overdue_90" : "overdue_90_plus";
  const used = termDays <= 0 ? 1 : Math.min(1, Math.max(0, days(billDate, today) / termDays));
  return { termDays, daysLeft, used, bucket };
}

/** In words: "12 days left", "due today", "5 days late". */
export function dueLifeText(daysLeft: number): string {
  if (daysLeft === 0) return "Due today";
  if (daysLeft > 0) return `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`;
  return `${-daysLeft} day${daysLeft === -1 ? "" : "s"} late`;
}
