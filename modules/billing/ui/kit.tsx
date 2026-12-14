"use client";
import { useEffect, useId, type ReactNode } from "react";
import { errorText, msg, QueuedOffline, sentForApproval, useI18n } from "@/modules/platform/client";
import type { CreditScore, Grade, Lateness } from "@/modules/payments/client";
import type { ClientGroupDTO } from "@/modules/parties/client";
import type { CustomerRowDTO } from "../types";

/** What the bill and customer screens share (GET /api/bills/setup). */
export interface Setup {
  customers: CustomerRowDTO[];
  groups: ClientGroupDTO[];
  products: Product[];
  cashAccounts: { id: number; name: string }[];
}
export interface Product {
  id: number;
  /** with its size, "Rose water 500 ml" */
  name: string;
  nameLocal: string | null;
  /** the product its sizes share, "Rose water" */
  baseName: string;
  /** "500 ml"; null = one size */
  size: string | null;
  /** to show sizes smallest first (in ml or g) */
  sizeRank: number;
  unit: string;
  allowDecimal: boolean;
  onHand: number;
  /** standard price today */
  listPrice: number | null;
}

/** ₹5,520 (paise only when there are any). */
/** ₹1,560 / ₹12.50; below zero as -₹100 */
export const rs = (n: number) => {
  const v = Math.round(n * 100) / 100;
  return `${v < 0 ? "-" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
/** 12.5 → "12.5", 10 → "10" */
export const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });

/** Inputs sized for a thumb on a phone (16px text so phones don't zoom in), tighter on a desk. */
export const box = "rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base sm:text-sm disabled:bg-neutral-50";
export const field = `w-full ${box}`;
export const primaryBtn = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-4 py-2.5 font-semibold text-white disabled:opacity-50 sm:py-2";
export const secondaryBtn = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-4 py-2.5 font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-50 sm:py-2";
export const moneyBtn = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-50 sm:py-2";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-neutral-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

/** A result line after an action: green when it went through, red when it was refused. */
export type Note = { ok: boolean; text: string } | null;
export function Notice({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p role={note.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
      {note.text}
    </p>
  );
}

/** The words to show for a failed save (already translated). Queued offline / sent for approval count as done. */
export function useFailure() {
  const { tr } = useI18n();
  return (x: unknown): Note => (x instanceof QueuedOffline || sentForApproval(x) ? { ok: true, text: tr(x.message) } : { ok: false, text: tr(errorText(x)) });
}

/**
 * A panel over the screen: the whole screen on a phone, a drawer on the right on a desk.
 * Escape or the backdrop closes it. When printing, only the panel is printed.
 */
export function Sheet({ title, sub, onClose, children, footer, testId }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; testId?: string }) {
  const { tr } = useI18n();
  const id = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end print:static print:block" role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="absolute inset-0 bg-neutral-900/30 print:hidden" onClick={onClose} aria-hidden />
      <section data-testid={testId} className="relative flex h-full w-full flex-col bg-white shadow-2xl md:max-w-[34rem] print:h-auto print:max-w-none print:shadow-none">
        <header className="flex shrink-0 items-center gap-2 border-b border-neutral-200 py-2 pl-2 pr-3 print:border-0 print:px-0">
          <button type="button" onClick={onClose} aria-label={tr("Close")} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 print:hidden">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          <div className="min-w-0 flex-1">
            <h2 id={id} className="truncate text-base font-semibold text-neutral-900">{title}</h2>
            {sub && <div className="truncate text-xs text-neutral-500">{sub}</div>}
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain print:overflow-visible">{children}</div>
        {footer && <div className="shrink-0 border-t border-neutral-200 bg-white px-4 py-3 print:hidden">{footer}</div>}
      </section>
    </div>
  );
}

/** A coloured pill: the state of a bill or a flag on a customer. */
export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  const cls = { green: "bg-emerald-50 text-emerald-800", amber: "bg-amber-50 text-amber-900", red: "bg-red-50 text-red-700", grey: "bg-neutral-100 text-neutral-600", blue: "bg-sky-50 text-sky-800" }[tone];
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}

/** Search box with a magnifier, full width. */
export function SearchBox({ value, onChange, placeholder, name }: { value: string; onChange: (v: string) => void; placeholder: string; name?: string }) {
  return (
    <div className="relative">
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </svg>
      <input type="search" value={value} name={name} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={`${field} pl-9`} />
    </div>
  );
}

/** Loading placeholder for a list. */
export function Loading() {
  return (
    <div className="space-y-2 p-4" aria-hidden>
      {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-neutral-100" />)}
    </div>
  );
}

export const matches = (needle: string, ...hay: (string | null | undefined)[]) => {
  const n = needle.trim().toLowerCase();
  return !n || hay.some((h) => h?.toLowerCase().includes(n));
};

// ---------------- lateness and reliability ----------------

type Tone = "green" | "amber" | "red" | "grey" | "blue";

/** How late an unpaid bill (or a customer's worst bill) is: always a word with the colour. */
export const LATENESS: Record<Lateness, { label: string; tone: Tone; text: string }> = {
  on_time: { label: msg("On time"), tone: "grey", text: "text-neutral-600" },
  late: { label: msg("Late"), tone: "amber", text: "text-amber-800" },
  very_late: { label: msg("Very late"), tone: "red", text: "text-red-700" },
};

const GRADE: Record<Grade, { tone: Tone; line: string }> = {
  A: { tone: "green", line: msg("Pays on time and keeps promises.") },
  B: { tone: "blue", line: msg("Usually pays, sometimes a little late.") },
  C: { tone: "amber", line: msg("Often late or breaks promises: keep reminding.") },
  D: { tone: "red", line: msg("Pays very late or breaks promises: be careful giving more credit.") },
  new: { tone: "grey", line: msg("New customer: not enough history to judge yet.") },
};

/** The reliability grade as a badge (A best, D worst). */
export function GradeBadge({ credit }: { credit: CreditScore }) {
  const { tr } = useI18n();
  const g = GRADE[credit.grade];
  return (
    <span title={tr(g.line)} data-testid="grade" className="inline-flex">
      <Pill tone={g.tone}>{credit.grade === "new" ? tr("New") : tr("Grade {grade}", { grade: credit.grade })}</Pill>
    </span>
  );
}

/** One plain sentence on what the grade means. */
export const gradeLine = (credit: CreditScore) => GRADE[credit.grade].line;

/** Sort order of grades, best first (new customers last). */
export const gradeRank = (g: Grade) => ({ A: 0, B: 1, C: 2, D: 3, new: 4 })[g];
