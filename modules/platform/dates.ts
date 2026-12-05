/**
 * Business dates (YYYY-MM-DD strings, India time) and reporting periods.
 * Periods follow the Indian financial year (1 April – 31 March): "FY 2026-27" = Apr 2026 … Mar 2027,
 * Q1 = Apr–Jun, Q2 = Jul–Sep, Q3 = Oct–Dec, Q4 = Jan–Mar.
 */
export type PeriodKind = "month" | "quarter" | "year";

export interface PeriodRange {
  kind: PeriodKind;
  /** canonical key: "2027-01" | "FY2026-Q4" | "FY2026" */
  key: string;
  label: string;
  /** inclusive, YYYY-MM-DD */
  from: string;
  to: string;
  /** YYYY-MM months covered, in order (for projections, which are monthly) */
  months: string[];
}

const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today in India (the server may run in UTC). */
export function todayIST(now = new Date()): string {
  const d = new Date(now.getTime() + 330 * 60_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Whole days from a to b (b − a). */
export function daysBetween(a: string, b: string): number {
  const ms = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((ms(b) - ms(a)) / 86400_000);
}

export const isDay = (s: string) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s);

function lastDay(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** First month (1-12) and calendar year of an FY quarter. */
function quarterStart(fy: number, q: number) {
  const m0 = 4 + (q - 1) * 3; // 4,7,10,13
  return m0 > 12 ? { y: fy + 1, m: m0 - 12 } : { y: fy, m: m0 };
}

function monthsFrom(y: number, m: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    const mm = m + i;
    return `${y + Math.floor((mm - 1) / 12)}-${pad(((mm - 1) % 12) + 1)}`;
  });
}

export const fyOf = (y: number, m: number) => (m >= 4 ? y : y - 1);
const fyLabel = (fy: number) => `FY ${fy}-${String(fy + 1).slice(2)}`;

export function periodRange(kind: PeriodKind, key: string): PeriodRange | null {
  let months: string[];
  let label: string;
  if (kind === "month") {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key);
    if (!m) return null;
    months = [key];
    label = `${MONTHS[+m[2] - 1]} ${m[1]}`;
  } else if (kind === "quarter") {
    const m = /^FY(\d{4})-Q([1-4])$/.exec(key);
    if (!m) return null;
    const { y, m: sm } = quarterStart(+m[1], +m[2]);
    months = monthsFrom(y, sm, 3);
    label = `Q${m[2]} ${fyLabel(+m[1])} (${MONTHS[sm - 1]}–${MONTHS[((sm + 1) % 12)]} ${y})`;
  } else {
    const m = /^FY(\d{4})$/.exec(key);
    if (!m) return null;
    months = monthsFrom(+m[1], 4, 12);
    label = `${fyLabel(+m[1])} (Apr ${m[1]} – Mar ${+m[1] + 1})`;
  }
  const [ly, lm] = months[months.length - 1].split("-").map(Number);
  return { kind, key, label, months, from: `${months[0]}-01`, to: `${months[months.length - 1]}-${pad(lastDay(ly, lm))}` };
}

/** The period containing `day`. */
export function periodKeyFor(kind: PeriodKind, day: string): string {
  const y = +day.slice(0, 4);
  const m = +day.slice(5, 7);
  if (kind === "month") return day.slice(0, 7);
  const fy = fyOf(y, m);
  if (kind === "year") return `FY${fy}`;
  const q = Math.floor(((m + 8) % 12) / 3) + 1; // Apr→1 … Jan→4
  return `FY${fy}-Q${q}`;
}

/** Recent periods for a picker, newest first. */
export function recentPeriods(kind: PeriodKind, today: string, count: number): PeriodRange[] {
  const out: PeriodRange[] = [];
  let day = today;
  const seen = new Set<string>();
  while (out.length < count) {
    const key = periodKeyFor(kind, day);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(periodRange(kind, key)!);
    }
    day = addDays(`${periodRange(kind, key)!.from}`, -1);
  }
  return out;
}
