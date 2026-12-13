"use client";
import { useMemo, useState } from "react";
import { downloadFile, emailText, formatNumber, formatRupees, msg, type OrgDTO, type PeriodKind, type PeriodRange, recentPeriods, shareFile, textTable, toCsv, todayIST, useI18n, useJson, whatsappText } from "@/modules/platform/client";
import type { ReportMeta, ReportRow, ReportTable } from "../reports";
import { RequirePermission, useSession } from "@/modules/identity/client";

type Result = ReportMeta & ReportTable & { period: PeriodRange; generatedAt: string; generatedBy: string };
const KINDS: { kind: PeriodKind; label: string }[] = [
  { kind: "month", label: msg("Monthly") },
  { kind: "quarter", label: msg("Quarterly") },
  { kind: "year", label: msg("Yearly") },
];
const MONTH_ABBR = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g;
const MONTH_INDEX = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Apr 2026 – Mar 2027" with the month names of the chosen language (English text stays as the server wrote it). */
const monthsIn = (text: string, locale: string) =>
  locale === "en-IN" ? text : text.replace(MONTH_ABBR, (m) => new Date(2000, MONTH_INDEX.indexOf(m), 1).toLocaleDateString(locale, { month: "short" }));

export function ReportsScreen() {
  return (
    <RequirePermission permission="reports.view">
      <Reports />
    </RequirePermission>
  );
}

const NO_REPORTS: ReportMeta[] = [];

function Reports() {
  const { tr, locale } = useI18n();
  const org = useJson<{ org: OrgDTO }>("/api/org").data?.org ?? null;
  const catalogue = useJson<{ reports: ReportMeta[] }>("/api/reports").data?.reports ?? NO_REPORTS;
  const [picked, setKey] = useState<string | null>(null);
  const key = picked ?? catalogue[0]?.key ?? null;
  const [kind, setKind] = useState<PeriodKind>("month");
  const periods = useMemo(() => recentPeriods(kind, todayIST(), kind === "month" ? 24 : kind === "quarter" ? 12 : 5), [kind]);
  const [period, setPeriod] = useState<string>(periods[0]?.key ?? "");
  // the previous report stays (dimmed) while the next one loads
  const report = useJson<Result>(key && period ? `/api/reports/${key}?kind=${kind}&period=${encodeURIComponent(period)}` : null);
  const { data: result, loading } = report;
  const error = loading ? null : report.error;

  const changeKind = (k: PeriodKind) => {
    setKind(k);
    setPeriod(recentPeriods(k, todayIST(), 1)[0].key);
  };
  const groups = [...new Set(catalogue.map((c) => c.group))];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50 print:bg-white">
      <div className="flex min-h-0 flex-1 print:block">
        <aside className="hidden w-72 shrink-0 overflow-auto border-r border-neutral-200 bg-white md:block print:hidden" data-testid="report-list">
          {groups.map((g) => (
            <div key={g}>
              <h2 className="bg-neutral-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">{tr(g)}</h2>
              {catalogue.filter((c) => c.group === g).map((c) => (
                <button key={c.key} type="button" onClick={() => setKey(c.key)} data-testid={`report-${c.key}`}
                  className={`block w-full border-b border-neutral-100 px-4 py-2.5 text-left ${key === c.key ? "bg-orange-50" : "hover:bg-neutral-50"}`}>
                  <div className="text-sm font-medium">{tr(c.title)}</div>
                  <div className="text-xs text-neutral-500">{tr(c.description)}</div>
                </button>
              ))}
            </div>
          ))}
        </aside>
        <main className="min-w-0 flex-1 overflow-auto p-3 sm:p-6 print:overflow-visible print:p-0">
          {/* on a phone the list of reports is a dropdown */}
          <select value={key ?? ""} onChange={(e) => setKey(e.target.value)} className="mb-3 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 font-medium md:hidden print:hidden" aria-label={tr("Report")} data-testid="report-pick">
            {groups.map((g) => (
              <optgroup key={g} label={tr(g)}>
                {catalogue.filter((c) => c.group === g).map((c) => <option key={c.key} value={c.key}>{tr(c.title)}</option>)}
              </optgroup>
            ))}
          </select>
          <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
            <div className="flex rounded-md border border-neutral-300 bg-white text-sm" role="tablist" aria-label={tr("Period type")}>
              {KINDS.map((k) => (
                <button key={k.kind} type="button" role="tab" aria-selected={kind === k.kind} onClick={() => changeKind(k.kind)}
                  className={`px-4 py-1.5 ${kind === k.kind ? "bg-neutral-800 text-white" : "text-neutral-700"}`}>{tr(k.label)}</button>
              ))}
            </div>
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm" aria-label={tr("Period")} data-testid="report-period">
              {periods.map((p) => <option key={p.key} value={p.key}>{monthsIn(p.label, locale)}</option>)}
            </select>
            {result && !loading && <ShareBar result={result} org={org} />}
          </div>
          {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
          {loading && !result && <div className="h-40 animate-pulse rounded-lg bg-white" />}
          {result && <ReportView result={result} org={org} dim={loading} />}
        </main>
      </div>
    </div>
  );
}

const fmt = (v: string | number | null | undefined, kind: string) =>
  v == null || v === "" ? "" : typeof v === "number" ? (kind === "pct" ? `${formatNumber(v, 1)}%` : kind === "money" ? formatRupees(v).slice(1) : formatNumber(v, 3)) : v;

/** "05 Dec 2026" as the server writes it, shown with the month name of the chosen language. */
const datesIn = (text: string, locale: string) =>
  locale === "en-IN" ? text : text.replace(/\b(\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})\b/g, (_, d, m, y) => `${d} ${monthsIn(m, locale)} ${y}`);

/** Numbers as formatted; text (item names, statuses, units, dates, notes from the server) in the chosen language. */
const cellText = (i18n: { tr: (s: string) => string; unitLabel: (c: string) => string; locale: string }, key: string, v: string | number | null | undefined, kind: string) => {
  const out = fmt(v, kind);
  if (typeof out !== "string") return out;
  return key === "unit" ? i18n.unitLabel(out) : datesIn(i18n.tr(out), i18n.locale);
};

/** The list of item names inside a note is translated name by name. */
const noteText = (tr: (s: string, v?: Record<string, string>) => string, locale: string, note: string) => {
  const m = /^(No active BOM \(not included\): )(.+)\.$/.exec(note);
  return datesIn(m ? tr("No active BOM (not included): {names}.", { names: m[2].split(", ").map((n) => tr(n)).join(", ") }) : tr(note), locale);
};

function ReportView({ result, org, dim }: { result: Result; org: OrgDTO | null; dim: boolean }) {
  const i18n = useI18n();
  const { tr, locale } = i18n;
  const r = result;
  const cell = (key: string, v: string | number | null | undefined, kind: string) => cellText(i18n, key, v, kind);
  return (
    <article className={`rounded-lg bg-white p-6 shadow-sm print:shadow-none ${dim ? "opacity-60" : ""}`} data-testid="report-view">
      <header className="mb-4 border-b border-neutral-200 pb-3">
        {org && <p className="text-sm text-neutral-500">{tr(org.name)}</p>}
        <h1 className="text-xl font-semibold">{tr(r.title)} — {monthsIn(r.period.label, locale)}</h1>
        <p className="text-xs text-neutral-500">
          {tr("{from} to {to} · generated {at} by {by}", { from: r.period.from, to: r.period.to, at: new Date(r.generatedAt).toLocaleString(locale), by: r.generatedBy })}
        </p>
      </header>
      {r.rows.length === 0 ? (
        <p className="py-8 text-center text-neutral-500" data-testid="report-empty">{tr("No data for this period.")}</p>
      ) : (
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="report-table">
          <thead className="text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              {r.columns.map((c) => (
                <th key={c.key} className={`border-b border-neutral-300 px-2 py-2 ${c.kind === "text" ? "text-left" : "text-right"}`}>{monthsIn(tr(c.label), locale)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.rows.map((row, i) => (
              <tr key={i} className="even:bg-neutral-50 print:even:bg-transparent">
                {r.columns.map((c) => (
                  <td key={c.key} className={`border-b border-neutral-100 px-2 py-1.5 ${c.kind === "text" ? "" : "tabular text-right"} ${highlight(c.key, row)}`}>{cell(c.key, row[c.key], c.kind)}</td>
                ))}
              </tr>
            ))}
          </tbody>
          {r.totals && (
            <tfoot>
              <tr className="font-semibold">
                {r.columns.map((c) => (
                  <td key={c.key} className={`border-t-2 border-neutral-300 px-2 py-2 ${c.kind === "text" ? "" : "tabular text-right"}`}>{cell(c.key, r.totals?.[c.key], c.kind)}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      )}
      {r.notes?.length ? (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-neutral-600">{r.notes.map((n) => <li key={n}>{noteText(tr, locale, n)}</li>)}</ul>
      ) : null}
    </article>
  );
}

/** Draw the eye to the numbers that need action. */
function highlight(key: string, row: ReportRow) {
  const v = row[key];
  if (typeof v !== "number" || v === 0) return "";
  if (/^(toBuy|shortage|wasted|expired)/i.test(key) && v > 0) return "font-semibold text-red-700";
  return "";
}

function ShareBar({ result, org }: { result: Result; org: OrgDTO | null }) {
  const { me } = useSession();
  const i18n = useI18n();
  const { tr, locale } = i18n;
  const [note, setNote] = useState<string | null>(null);
  const file = `${result.key}-${result.period.key}.csv`;
  const csv = () =>
    toCsv(
      result.columns.map((c) => monthsIn(tr(c.label), locale)),
      [...result.rows, ...(result.totals ? [result.totals] : [])].map((row) => result.columns.map((c) => (typeof row[c.key] === "string" ? cell(c.key, row[c.key], c.kind) : row[c.key]))),
    );
  const cell = (key: string, v: string | number | null | undefined, kind: string) => cellText(i18n, key, v, kind);
  const summary = () => {
    const [first, ...rest] = result.columns;
    const label = (c: (typeof result.columns)[number]) => monthsIn(tr(c.label), locale);
    const lines = result.rows.map((row) => `• ${cell(first.key, row[first.key], first.kind)}: ${rest.slice(0, 3).map((c) => `${label(c)} ${cell(c.key, row[c.key], c.kind) || "—"}`).join(", ")}`);
    return textTable(`${org ? tr(org.name) : ""}\n${tr(result.title)} — ${monthsIn(result.period.label, locale)}`, lines, tr("Sent by {name}", { name: me?.displayName ?? "" }), undefined, (n) => tr("…and {n} more (see attached file)", { n }));
  };

  async function whatsapp() {
    // Phones: attach the real file. Desktop: download it + open WhatsApp with a summary to paste/attach.
    if (await shareFile(file, csv(), "text/csv", summary())) return;
    downloadFile(file, csv(), "text/csv");
    whatsappText(summary());
    setNote(tr("The file {file} was downloaded — attach it in WhatsApp with the 📎 button if needed.", { file }));
  }
  const btn = "rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50";
  return (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void whatsapp()} className="rounded-md bg-[#25D366] px-3 py-1.5 text-sm font-semibold text-white" data-testid="share-whatsapp">{tr("WhatsApp")}</button>
      <button type="button" onClick={() => { downloadFile(file, csv(), "text/csv"); emailText(`${tr(result.title)} — ${monthsIn(result.period.label, locale)}`, `${summary()}\n\n${tr("(The full report is attached as {file}.)", { file })}`); setNote(tr("Attach the downloaded {file} to the email.", { file })); }} className={btn}>{tr("Email")}</button>
      <button type="button" onClick={() => downloadFile(file, csv(), "text/csv")} className={btn} data-testid="download-csv">{tr("Excel / CSV")}</button>
      <button type="button" onClick={() => window.print()} className={btn}>{tr("Print / PDF")}</button>
      {note && <span className="basis-full text-right text-xs text-neutral-500">{note}</span>}
    </div>
  );
}
