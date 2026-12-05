"use client";
import { useEffect, useMemo, useState } from "react";
import { downloadFile, emailText, formatNumber, formatRupees, type OrgDTO, type PeriodKind, type PeriodRange, recentPeriods, shareFile, textTable, toCsv, todayIST, whatsappText } from "@/modules/platform/client";
import type { ReportMeta, ReportRow, ReportTable } from "../reports";
import { RequirePermission, useSession } from "@/modules/identity/client";

type Result = ReportMeta & ReportTable & { period: PeriodRange; generatedAt: string; generatedBy: string };
const KINDS: { kind: PeriodKind; label: string }[] = [
  { kind: "month", label: "Monthly" },
  { kind: "quarter", label: "Quarterly" },
  { kind: "year", label: "Yearly" },
];

export function ReportsScreen() {
  return (
    <RequirePermission permission="reports.view">
      <Reports />
    </RequirePermission>
  );
}

function Reports() {
  const [org, setOrg] = useState<OrgDTO | null>(null);
  const [catalogue, setCatalogue] = useState<ReportMeta[]>([]);
  const [key, setKey] = useState<string | null>(null);
  const [kind, setKind] = useState<PeriodKind>("month");
  const periods = useMemo(() => recentPeriods(kind, todayIST(), kind === "month" ? 24 : kind === "quarter" ? 12 : 5), [kind]);
  const [period, setPeriod] = useState<string>(periods[0]?.key ?? "");
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/org").then(async (r) => r.ok && setOrg((await r.json()).org));
    void fetch("/api/reports").then(async (r) => {
      if (!r.ok) return;
      const list = (await r.json()).reports as ReportMeta[];
      setCatalogue(list);
      setKey((k) => k ?? list[0]?.key ?? null);
    });
  }, []);

  useEffect(() => {
    if (!key || !period) return;
    const ctl = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag for the fetch below
    setLoading(true);
    setError(null);
    fetch(`/api/reports/${key}?kind=${kind}&period=${encodeURIComponent(period)}`, { signal: ctl.signal })
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) throw new Error(b.message ?? "Could not load the report");
        setResult(b);
      })
      .catch((e) => e.name !== "AbortError" && setError(navigator.onLine ? e.message : "No internet connection — connect and try again."))
      .finally(() => setLoading(false));
    return () => ctl.abort();
  }, [key, kind, period]);

  const changeKind = (k: PeriodKind) => {
    setKind(k);
    setPeriod(recentPeriods(k, todayIST(), 1)[0].key);
  };
  const groups = [...new Set(catalogue.map((c) => c.group))];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50 print:bg-white">
      <div className="flex min-h-0 flex-1 print:block">
        <aside className="w-72 shrink-0 overflow-auto border-r border-neutral-200 bg-white print:hidden" data-testid="report-list">
          {groups.map((g) => (
            <div key={g}>
              <h2 className="bg-neutral-50 px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">{g}</h2>
              {catalogue.filter((c) => c.group === g).map((c) => (
                <button key={c.key} type="button" onClick={() => setKey(c.key)} data-testid={`report-${c.key}`}
                  className={`block w-full border-b border-neutral-100 px-4 py-2.5 text-left ${key === c.key ? "bg-orange-50" : "hover:bg-neutral-50"}`}>
                  <div className="text-sm font-medium">{c.title}</div>
                  <div className="text-xs text-neutral-500">{c.description}</div>
                </button>
              ))}
            </div>
          ))}
        </aside>
        <main className="min-w-0 flex-1 overflow-auto p-6 print:overflow-visible print:p-0">
          <div className="mb-4 flex flex-wrap items-center gap-3 print:hidden">
            <div className="flex rounded-md border border-neutral-300 bg-white text-sm" role="tablist" aria-label="Period type">
              {KINDS.map((k) => (
                <button key={k.kind} type="button" role="tab" aria-selected={kind === k.kind} onClick={() => changeKind(k.kind)}
                  className={`px-4 py-1.5 ${kind === k.kind ? "bg-neutral-800 text-white" : "text-neutral-700"}`}>{k.label}</button>
              ))}
            </div>
            <select value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm" aria-label="Period" data-testid="report-period">
              {periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
            {result && !loading && <ShareBar result={result} org={org} />}
          </div>
          {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {loading && !result && <div className="h-40 animate-pulse rounded-lg bg-white" />}
          {result && <ReportView result={result} org={org} dim={loading} />}
        </main>
      </div>
    </div>
  );
}

const fmt = (v: string | number | null | undefined, kind: string) =>
  v == null || v === "" ? "" : typeof v === "number" ? (kind === "pct" ? `${formatNumber(v, 1)}%` : kind === "money" ? formatRupees(v).slice(1) : formatNumber(v, 3)) : v;

function ReportView({ result, org, dim }: { result: Result; org: OrgDTO | null; dim: boolean }) {
  const r = result;
  return (
    <article className={`rounded-lg bg-white p-6 shadow-sm print:shadow-none ${dim ? "opacity-60" : ""}`} data-testid="report-view">
      <header className="mb-4 border-b border-neutral-200 pb-3">
        {org && <p className="text-sm text-neutral-500">{org.name}</p>}
        <h1 className="text-xl font-semibold">{r.title} — {r.period.label}</h1>
        <p className="text-xs text-neutral-500">
          {r.period.from} to {r.period.to} · generated {new Date(r.generatedAt).toLocaleString("en-IN")} by {r.generatedBy}
        </p>
      </header>
      {r.rows.length === 0 ? (
        <p className="py-8 text-center text-neutral-500" data-testid="report-empty">No data for this period.</p>
      ) : (
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="report-table">
          <thead className="text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              {r.columns.map((c) => (
                <th key={c.key} className={`border-b border-neutral-300 px-2 py-2 ${c.kind === "text" ? "text-left" : "text-right"}`}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.rows.map((row, i) => (
              <tr key={i} className="even:bg-neutral-50 print:even:bg-transparent">
                {r.columns.map((c) => (
                  <td key={c.key} className={`border-b border-neutral-100 px-2 py-1.5 ${c.kind === "text" ? "" : "tabular text-right"} ${highlight(c.key, row)}`}>{fmt(row[c.key], c.kind)}</td>
                ))}
              </tr>
            ))}
          </tbody>
          {r.totals && (
            <tfoot>
              <tr className="font-semibold">
                {r.columns.map((c) => (
                  <td key={c.key} className={`border-t-2 border-neutral-300 px-2 py-2 ${c.kind === "text" ? "" : "tabular text-right"}`}>{fmt(r.totals?.[c.key], c.kind)}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      )}
      {r.notes?.length ? (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-neutral-600">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>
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
  const [note, setNote] = useState<string | null>(null);
  const file = `${result.key}-${result.period.key}.csv`;
  const csv = () =>
    toCsv(
      result.columns.map((c) => c.label),
      [...result.rows, ...(result.totals ? [result.totals] : [])].map((row) => result.columns.map((c) => row[c.key])),
    );
  const summary = () => {
    const [first, ...rest] = result.columns;
    const lines = result.rows.map((row) => `• ${row[first.key]}: ${rest.slice(0, 3).map((c) => `${c.label} ${fmt(row[c.key], c.kind) || "—"}`).join(", ")}`);
    return textTable(`${org?.name ?? ""}\n${result.title} — ${result.period.label}`, lines, `Sent by ${me?.displayName ?? ""}`);
  };

  async function whatsapp() {
    // Phones: attach the real file. Desktop: download it + open WhatsApp with a summary to paste/attach.
    if (await shareFile(file, csv(), "text/csv", summary())) return;
    downloadFile(file, csv(), "text/csv");
    whatsappText(summary());
    setNote(`The file ${file} was downloaded — attach it in WhatsApp with the 📎 button if needed.`);
  }
  const btn = "rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50";
  return (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void whatsapp()} className="rounded-md bg-[#25D366] px-3 py-1.5 text-sm font-semibold text-white" data-testid="share-whatsapp">WhatsApp</button>
      <button type="button" onClick={() => { downloadFile(file, csv(), "text/csv"); emailText(`${result.title} — ${result.period.label}`, `${summary()}\n\n(The full report is attached as ${file}.)`); setNote(`Attach the downloaded ${file} to the email.`); }} className={btn}>Email</button>
      <button type="button" onClick={() => downloadFile(file, csv(), "text/csv")} className={btn} data-testid="download-csv">Excel / CSV</button>
      <button type="button" onClick={() => window.print()} className={btn}>Print / PDF</button>
      {note && <span className="basis-full text-right text-xs text-neutral-500">{note}</span>}
    </div>
  );
}
