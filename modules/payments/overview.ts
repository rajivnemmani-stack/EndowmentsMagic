/**
 * Payments dashboard figures (pure, client-safe): what is owed to us and what we owe, how late,
 * who owes the most, and what falls due in the coming weeks.
 */
import { addDays } from "@/modules/platform/client";
import { AGE_BUCKETS, dueLife, type AgeBucket } from "./due-life";
import type { DueDirection, DueDTO } from "./types";

type Way = Record<DueDirection, number>;
const zero = (): Way => ({ receive: 0, pay: 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface PartyStanding {
  direction: DueDirection;
  partyId: number;
  partyName: string;
  partyPhone: string | null;
  openDues: number;
  outstanding: number;
  overdue: number;
  /** most days late among its dues (0 = nothing late) */
  maxDaysLate: number;
  nextDueDate: string | null;
}

export interface PaymentsOverview {
  outstanding: Way;
  overdue: Way;
  overdueCount: Way;
  dueThisWeek: Way;
  openCount: Way;
  /** receivable − payable: positive = more is coming in than going out */
  net: number;
  aging: { key: AgeBucket; label: string; receive: number; pay: number }[];
  /** next 4 weeks (week 1 starts today) */
  weeks: { label: string; from: string; to: string; receive: number; pay: number }[];
  /** parties with an open balance, most overdue first, then largest balance */
  parties: PartyStanding[];
  /** open dues that are late, the latest first */
  late: (DueDTO & { daysLate: number })[];
}

const isOpen = (d: DueDTO) => d.status === "open" || d.status === "part_paid";
const short = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function paymentsOverview(dues: DueDTO[], today: string): PaymentsOverview {
  const open = dues.filter((d) => isOpen(d) && d.balance > 0);
  const outstanding = zero(), overdue = zero(), overdueCount = zero(), dueThisWeek = zero(), openCount = zero();
  const aging = AGE_BUCKETS.map((b) => ({ ...b, receive: 0, pay: 0 }));
  const weeks = [0, 1, 2, 3].map((i) => {
    const from = addDays(today, i * 7), to = addDays(today, i * 7 + 6);
    return { label: i === 0 ? "This week" : `${short(from)} – ${short(to)}`, from, to, receive: 0, pay: 0 };
  });
  const parties = new Map<string, PartyStanding>();
  const late: (DueDTO & { daysLate: number })[] = [];

  for (const d of open) {
    const w = d.direction;
    const life = dueLife(d.billDate, d.dueDate, today);
    outstanding[w] += d.balance;
    openCount[w]++;
    aging.find((a) => a.key === life.bucket)![w] += d.balance;
    if (life.daysLeft < 0) {
      overdue[w] += d.balance;
      overdueCount[w]++;
      late.push({ ...d, daysLate: -life.daysLeft });
    }
    if (life.daysLeft >= 0 && life.daysLeft <= 7) dueThisWeek[w] += d.balance;
    const wk = weeks.find((x) => d.dueDate >= x.from && d.dueDate <= x.to);
    if (wk) wk[w] += d.balance;

    const key = `${w}:${d.partyId}`;
    const p = parties.get(key) ?? { direction: w, partyId: d.partyId, partyName: d.partyName, partyPhone: d.partyPhone, openDues: 0, outstanding: 0, overdue: 0, maxDaysLate: 0, nextDueDate: null };
    p.openDues++;
    p.outstanding += d.balance;
    if (life.daysLeft < 0) {
      p.overdue += d.balance;
      p.maxDaysLate = Math.max(p.maxDaysLate, -life.daysLeft);
    } else if (!p.nextDueDate || d.dueDate < p.nextDueDate) p.nextDueDate = d.dueDate;
    parties.set(key, p);
  }
  const round = (x: Way) => ({ receive: r2(x.receive), pay: r2(x.pay) });
  return {
    outstanding: round(outstanding),
    overdue: round(overdue),
    overdueCount,
    dueThisWeek: round(dueThisWeek),
    openCount,
    net: r2(outstanding.receive - outstanding.pay),
    aging: aging.map((a) => ({ ...a, receive: r2(a.receive), pay: r2(a.pay) })),
    weeks: weeks.map((x) => ({ ...x, receive: r2(x.receive), pay: r2(x.pay) })),
    parties: [...parties.values()]
      .map((p) => ({ ...p, outstanding: r2(p.outstanding), overdue: r2(p.overdue) }))
      .sort((a, b) => b.overdue - a.overdue || b.outstanding - a.outstanding),
    late: late.sort((a, b) => b.daysLate - a.daysLate || b.balance - a.balance),
  };
}
