/**
 * How reliable a customer is about paying, from their own history. Pure (client-safe, tested).
 *
 * Each bill has a target day: the day they promised, or else its due date (bill date + credit days).
 *   on time    paid by the target, or not yet at it
 *   late       past the target
 *   very late  more than twice the time they asked for: today - bill date > 2 x (target - bill date)
 *
 * Score out of 100, starting at 100:
 *   - up to 35 for how late paid bills were paid (1.5 per day late on average)
 *   - up to 35 for promises broken (a promise half kept counts half)
 *   - 20 if a bill is very late now, else 8 if one is late now
 *   - up to 10 for how long the oldest late bill has waited (1 per 3 days)
 * Grade: A 85+, B 70+, C 50+, D below. "New" until there is something to judge.
 */

export type Lateness = "on_time" | "late" | "very_late";
export type Grade = "A" | "B" | "C" | "D" | "new";

const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Where an unpaid bill stands today. */
export function billLateness(b: { billDate: string; dueDate: string; promisedOn: string | null }, today: string): Lateness {
  const target = b.promisedOn ?? b.dueDate;
  if (today <= target) return "on_time";
  const window = Math.max(1, days(b.billDate, target));
  return days(b.billDate, today) > 2 * window ? "very_late" : "late";
}

export interface CreditInput {
  /** the customer's bills (not cancelled) with the payments on them */
  bills: { billDate: string; dueDate: string; promisedOn: string | null; amount: number; balance: number; payments: { paidOn: string; amount: number }[] }[];
  promises: { promisedOn: string; madeOn: string; owedThen: number }[];
}

export interface CreditScore {
  score: number | null;
  grade: Grade;
  /** worst state of an unpaid bill now */
  now: Lateness | null;
  /** average days late on paid bills (null = none paid yet) */
  avgDaysLate: number | null;
  promisesKept: number;
  promisesBroken: number;
  /** promises half kept (some money by the day, not all) */
  promisesPartly: number;
  /** short reasons, worst first, for showing next to the grade */
  reasons: string[];
}

export function creditScore(c: CreditInput, today: string): CreditScore {
  const reasons: string[] = [];
  // paid bills: when the last money came, against the target
  const paid = c.bills.filter((b) => b.balance <= 0.001 && b.payments.length);
  const lates = paid.map((b) => {
    const last = b.payments.reduce((m, p) => (p.paidOn > m ? p.paidOn : m), b.payments[0].paidOn);
    return Math.max(0, days(b.promisedOn ?? b.dueDate, last));
  });
  const avgDaysLate = lates.length ? Math.round((lates.reduce((s, d) => s + d, 0) / lates.length) * 10) / 10 : null;

  // promises whose day has passed: was the money in by then?
  const allPayments = c.bills.flatMap((b) => b.payments);
  let kept = 0;
  let partly = 0;
  let broken = 0;
  for (const p of c.promises) {
    if (p.promisedOn >= today) continue; // not judged yet
    const got = allPayments.filter((x) => x.paidOn >= p.madeOn && x.paidOn <= p.promisedOn).reduce((s, x) => s + x.amount, 0);
    if (got >= p.owedThen - 0.001) kept++;
    else if (got >= p.owedThen / 2) partly++;
    else broken++;
  }

  const open = c.bills.filter((b) => b.balance > 0.001);
  const states = open.map((b) => billLateness(b, today));
  const now: Lateness | null = !open.length ? null : states.includes("very_late") ? "very_late" : states.includes("late") ? "late" : "on_time";
  const oldestLate = open.filter((b) => billLateness(b, today) !== "on_time").reduce((m, b) => Math.max(m, days(b.promisedOn ?? b.dueDate, today)), 0);

  const judged = paid.length + kept + partly + broken;
  if (!judged && now !== "late" && now !== "very_late") return { score: null, grade: "new", now, avgDaysLate, promisesKept: 0, promisesBroken: 0, promisesPartly: 0, reasons: [] };

  let score = 100;
  if (avgDaysLate !== null && avgDaysLate > 0) {
    score -= Math.min(35, avgDaysLate * 1.5);
    reasons.push(`pays ${avgDaysLate} days late on average`);
  }
  const promised = kept + partly + broken;
  if (promised && broken + partly) {
    score -= 35 * ((broken + partly / 2) / promised);
    reasons.push(`broke ${broken + partly} of ${promised} promises`);
  }
  if (now === "very_late") {
    score -= 20;
    reasons.unshift("a bill is very late now");
  } else if (now === "late") {
    score -= 8;
    reasons.unshift("a bill is late now");
  }
  score -= Math.min(10, oldestLate / 3);
  score = Math.max(0, Math.round(score));
  const grade: Grade = score >= 85 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D";
  return { score, grade, now, avgDaysLate, promisesKept: kept, promisesBroken: broken, promisesPartly: partly, reasons };
}
