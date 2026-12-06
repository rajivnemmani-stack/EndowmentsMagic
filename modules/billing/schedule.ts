import { addDays } from "@/modules/platform/client";

/**
 * Does this unpaid bill get a reminder today? (see reminders.ts). Pure.
 * target = the day they promised, else the due date. First reminder on the target day,
 * then one every `everyDays` days after the last one.
 */
export function remindToday(
  d: { dueDate: string; promisedOn: string | null; reminderCount: number; lastRemindedOn: string | null },
  s: { everyDays: number; maxCount: number | null },
  today: string,
): boolean {
  const target = d.promisedOn ?? d.dueDate;
  if (target > today) return false;
  if (s.maxCount !== null && d.reminderCount >= s.maxCount) return false;
  if (!d.lastRemindedOn || d.lastRemindedOn < target) return true;
  return addDays(d.lastRemindedOn, s.everyDays) <= today;
}
