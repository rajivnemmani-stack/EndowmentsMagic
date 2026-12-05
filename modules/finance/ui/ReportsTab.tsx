"use client";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, downloadFile, toCsv, todayIST } from "@/modules/platform/client";
import type { Statement } from "../types";
import { useSession } from "@/modules/identity/client";
import { fmtDate, rs, type Books } from "./AccountsScreen";

type Kind = "ie" | "rp" | "bs" | "tb" | "ledger" | "vendors";
const REPORTS: { key: Kind; title: string; hint: string }[] = [
  { key: "ie", title: "Income & Expenditure", hint: "Did we earn more than we spent?" },
  { key: "rp", title: "Receipts & Payments", hint: "Cash and bank: what came in and went out" },
  { key: "bs", title: "Balance sheet", hint: "What we own and owe on a date" },
  { key: "tb", title: "Trial balance", hint: "Every account's balance (for the auditor)" },
  { key: "ledger", title: "Ledger / cash book", hint: "Every entry of one account" },
  { key: "vendors", title: "Vendor outstanding", hint: "Who we owe, and since when" },
];
const AS_ON: Kind[] = ["bs", "tb", "vendors"];

type Ledger = {
  account: { id: number; code: string; name: string };
  period: string;
  opening: number;
  closing: number;
  totals: { debit: number; credit: number };
  entries: { id: number; date: string; voucherNo: string; narration: string; against: string; debit: number; credit: number; balance: number; reversed: boolean; supplier: string | null }[];
};
type Vendors = { period: string; rows: { supplierId: number; name: string; entity: string; balance: number; buckets: number[]; oldest: string | null }[] };

/** Indian financial year starts 1 April */
function fyStart(d: string) {
  const y = +d.slice(0, 4);
  return `${+d.slice(5, 7) >= 4 ? y : y - 1}-04-01`;
}

export function ReportsTab({ books, orgName }: { books: Books; orgName: string }) {
  const sp = useSearchParams();
  const { me } = useSession();
  const today = todayIST();
  const [kind, setKind] = useState<Kind>((REPORTS.find((r) => r.key === sp.get("report"))?.key ?? "ie") as Kind);
  const [from, setFrom] = useState(fyStart(today));
  const [to, setTo] = useState(today);
  const [scope, setScope] = useState<"active" | "all">("active");
  const [accountId, setAccountId] = useState(Number(sp.get("account")) || books.accounts.find((a) => a.systemKey === "cash_counter")?.id || 0);
  const [data, setData] = useState<Statement | Ledger | Vendors | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const many = (me?.entities.length ?? 0) > 1;

  const load = useCallback(async () => {
    setData(null);
    const q = new URLSearchParams({ kind, from, to, scope: kind === "ledger" ? "active" : scope, ...(kind === "ledger" ? { accountId: String(accountId) } : {}) });
    const r = await fetch(`/api/accounts/reports?${q}`);
    const b = await r.json();
    if (!r.ok) return setErr(b.message);
    setErr(null);
    setData(b);
  }, [kind, from, to, scope, accountId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    void load();
  }, [load]);

  const presets = useMemo(() => {
    const fy = fyStart(today);
    const prevFy = `${+fy.slice(0, 4) - 1}-04-01`;
    const m = `${today.slice(0, 7)}-01`;
    const pm = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).toISOString().slice(0, 10);
    return [
      { label: "This FY", from: fy, to: today },
      { label: "Last FY", from: prevFy, to: addDays(fy, -1) },
      { label: "This month", from: m, to: today },
      { label: "Last month", from: pm, to: addDays(m, -1) },
    ];
  }, [today]);

  function exportCsv() {
    if (!data) return;
    const title = REPORTS.find((r) => r.key === kind)!.title;
    if ("sections" in data) {
      const cols = data.entities.length > 1 ? [...data.entities.map((e) => e.name), "Total"] : ["Amount"];
      const rows: (string | number)[][] = [];
      for (const s of data.sections) {
        rows.push([s.title, "", ...(data.entities.length > 1 ? [...s.values, s.total] : [s.total])]);
        for (const l of s.lines) rows.push([`  ${l.name}`, l.code, ...(data.entities.length > 1 ? [...l.values, l.total] : [l.total])]);
      }
      for (const f of data.footer) rows.push([f.label, "", ...(data.entities.length > 1 ? [...f.values, f.total] : [f.total])]);
      downloadFile(`${title} ${data.period}.csv`, toCsv(["Particulars", "Code", ...cols], rows), "text/csv");
    } else if ("entries" in data) {
      downloadFile(`Ledger ${data.account.name} ${data.period}.csv`, toCsv(["Date", "Voucher", "Details", "Against", "Debit", "Credit", "Balance"], [["", "", "Opening balance", "", "", "", data.opening], ...data.entries.map((e) => [e.date, e.voucherNo, e.narration, e.against, e.debit || "", e.credit || "", e.balance])]), "text/csv");
    } else {
      downloadFile(`Vendor outstanding ${data.period}.csv`, toCsv(["Vendor", "Entity", "Owed", "0-30 days", "31-60", "61-90", "Over 90", "Oldest unpaid"], data.rows.map((r) => [r.name, r.entity, r.balance, ...r.buckets, r.oldest ?? ""])), "text/csv");
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 p-4 print:p-0">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 print:hidden" role="radiogroup" aria-label="Statement">
        {REPORTS.map((r) => (
          <button key={r.key} type="button" role="radio" aria-checked={kind === r.key} onClick={() => setKind(r.key)} data-testid={`report-${r.key}`}
            className={`rounded-lg border p-3 text-left text-sm ${kind === r.key ? "border-brand bg-orange-50" : "border-black/10 bg-white hover:bg-neutral-50"}`}>
            <div className="font-semibold">{r.title}</div>
            <div className="text-xs text-neutral-500">{r.hint}</div>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-black/10 bg-white p-3 text-sm print:hidden">
        {!AS_ON.includes(kind) && (
          <>
            <div className="flex gap-1">
              {presets.map((p) => (
                <button key={p.label} type="button" onClick={() => { setFrom(p.from); setTo(p.to); }} className={`rounded-full border px-3 py-1 text-xs ${from === p.from && to === p.to ? "border-neutral-800 bg-neutral-800 text-white" : "border-neutral-300"}`}>{p.label}</button>
              ))}
            </div>
            <label><span className="mb-1 block text-xs text-neutral-600">From</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
          </>
        )}
        <label><span className="mb-1 block text-xs text-neutral-600">{AS_ON.includes(kind) ? "As on" : "To"}</span><input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        {kind === "ledger" ? (
          <label><span className="mb-1 block text-xs text-neutral-600">Account</span>
            <select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} className="rounded border border-neutral-300 px-2 py-1" data-testid="ledger-account">
              {books.accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
            </select>
          </label>
        ) : many && (
          <label><span className="mb-1 block text-xs text-neutral-600">Temples / entities</span>
            <select value={scope} onChange={(e) => setScope(e.target.value as "active" | "all")} className="rounded border border-neutral-300 px-2 py-1" data-testid="report-scope">
              <option value="active">{me?.entity.name}</option>
              <option value="all">All, side by side (consolidated)</option>
            </select>
          </label>
        )}
        <button type="button" onClick={exportCsv} className="ml-auto rounded border border-neutral-300 px-3 py-1.5">⬇ Excel (CSV)</button>
        <button type="button" onClick={() => window.print()} className="rounded border border-neutral-300 px-3 py-1.5">🖨 Print</button>
      </div>

      {err && <p role="alert" className="rounded bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="rounded-lg border border-black/10 bg-white p-4 print:border-0 print:p-0">
        {!data ? (
          <div className="h-48 animate-pulse" />
        ) : "sections" in data ? (
          <StatementView s={data} orgName={scope === "all" ? "All temples / entities" : orgName} />
        ) : "entries" in data ? (
          <LedgerView l={data} orgName={orgName} />
        ) : (
          <VendorsView v={data} />
        )}
      </div>
    </div>
  );
}

function Heading({ title, orgName, period }: { title: string; orgName: string; period: string }) {
  return (
    <div className="mb-3 text-center">
      <div className="text-xs uppercase tracking-wide text-neutral-500">{orgName}</div>
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="text-sm text-neutral-600">{period}</div>
    </div>
  );
}

function StatementView({ s, orgName }: { s: Statement; orgName: string }) {
  const multi = s.entities.length > 1;
  const nums = (values: number[], total: number, cls = "") =>
    (multi ? [...values, total] : [total]).map((v, i) => (
      <td key={i} className={`px-3 py-1 text-right tabular-nums ${cls}`}>{Math.abs(v) < 0.005 ? "–" : v < 0 ? `(${rs(-v)})` : rs(v)}</td>
    ));
  return (
    <div data-testid="statement">
      <Heading title={s.title} orgName={orgName} period={s.period} />
      {s.balanced !== undefined && (
        <p className={`mb-2 text-center text-xs ${s.balanced ? "text-green-800" : "text-red-700"}`}>{s.balanced ? "✓ Balanced" : "⚠ Not balanced — please tell the administrator"}</p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          {multi && (
            <thead className="text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="px-3 py-1 text-left">Particulars</th>
                {s.entities.map((e) => <th key={e.id} className="px-3 py-1 text-right">{e.name}</th>)}
                <th className="px-3 py-1 text-right">Total</th>
              </tr>
            </thead>
          )}
          <tbody>
            {s.sections.map((sec) => (
              <SectionRows key={sec.title} sec={sec} nums={nums} />
            ))}
            {s.footer.map((f) => (
              <tr key={f.label} className={f.emphasis ? "bg-orange-50 font-semibold" : "font-semibold"}>
                <td className="border-t-2 border-neutral-300 px-3 py-2">{f.label}</td>
                {nums(f.values, f.total, "border-t-2 border-neutral-300 py-2")}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.kind === "ie" && <p className="mt-3 text-xs text-neutral-500">Income and expenditure of the period, including entries made automatically from sales, goods received and stock (at purchase cost). Figures in brackets are negative.</p>}
      {s.kind === "bs" && <p className="mt-3 text-xs text-neutral-500">The surplus to date is all income less all expenditure since the books began; it belongs to the general fund.</p>}
    </div>
  );
}

function SectionRows({ sec, nums }: { sec: Statement["sections"][number]; nums: (v: number[], t: number, c?: string) => React.ReactNode }) {
  const groups = [...new Set(sec.lines.map((l) => l.group))];
  return (
    <>
      <tr className="bg-neutral-50 font-semibold">
        <td className="px-3 py-1.5">{sec.title}</td>
        {sec.lines.length === 0 ? nums(sec.values, sec.total) : nums(sec.values.map(() => 0), 0, "text-transparent")}
      </tr>
      {groups.map((g) => (
        <GroupRows key={g} lines={sec.lines.filter((l) => l.group === g)} title={groups.length > 1 || g !== sec.title ? g : null} nums={nums} />
      ))}
      {sec.lines.length > 0 && (
        <tr className="font-medium">
          <td className="border-t border-neutral-200 px-3 py-1">Total {sec.title.toLowerCase()}</td>
          {nums(sec.values, sec.total, "border-t border-neutral-200")}
        </tr>
      )}
    </>
  );
}

function GroupRows({ lines, title, nums }: { lines: Statement["sections"][number]["lines"]; title: string | null; nums: (v: number[], t: number, c?: string) => React.ReactNode }) {
  return (
    <>
      {title && <tr><td colSpan={99} className="px-3 pt-1.5 text-xs uppercase tracking-wide text-neutral-500">{title}</td></tr>}
      {lines.map((l) => (
        <tr key={l.code}>
          <td className="px-3 py-1 pl-6"><span className="mr-2 font-mono text-xs text-neutral-400">{l.code}</span>{l.name}</td>
          {nums(l.values, l.total)}
        </tr>
      ))}
    </>
  );
}

function LedgerView({ l, orgName }: { l: Ledger; orgName: string }) {
  return (
    <div data-testid="ledger">
      <Heading title={`${l.account.code} ${l.account.name}`} orgName={orgName} period={l.period} />
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
          <tr>{["Date", "Voucher", "Details", "Against", "Debit", "Credit", "Balance"].map((h) => <th key={h} className={`border-b border-neutral-200 px-2 py-1.5 ${["Debit", "Credit", "Balance"].includes(h) ? "text-right" : ""}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="tabular-nums">
          <tr className="font-medium"><td className="px-2 py-1" colSpan={6}>Opening balance</td><td className="px-2 py-1 text-right">{rs(l.opening)}</td></tr>
          {l.entries.map((e) => (
            <tr key={e.id} className={e.reversed ? "text-neutral-400" : ""}>
              <td className="whitespace-nowrap border-b border-neutral-100 px-2 py-1">{fmtDate(e.date)}</td>
              <td className="border-b border-neutral-100 px-2 py-1 font-mono text-xs">{e.voucherNo}</td>
              <td className="border-b border-neutral-100 px-2 py-1">{e.narration}{e.supplier && <span className="text-neutral-500"> · {e.supplier}</span>}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-xs text-neutral-600">{e.against}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-right">{e.debit ? rs(e.debit) : ""}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-right">{e.credit ? rs(e.credit) : ""}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-right">{rs(e.balance)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="border-t-2 border-neutral-300 px-2 py-1.5" colSpan={4}>Closing balance</td>
            <td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(l.totals.debit)}</td>
            <td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(l.totals.credit)}</td>
            <td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(l.closing)}</td>
          </tr>
        </tbody>
      </table>
      {l.entries.length === 0 && <p className="py-6 text-center text-sm text-neutral-500">No entries in this period.</p>}
    </div>
  );
}

function VendorsView({ v }: { v: Vendors }) {
  const total = v.rows.reduce((s, r) => s + r.balance, 0);
  const multi = new Set(v.rows.map((r) => r.entity)).size > 1;
  return (
    <div data-testid="vendors">
      <Heading title="Vendor outstanding" orgName="" period={v.period} />
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
          <tr>{["Vendor", ...(multi ? ["Temple"] : []), "We owe", "0–30 days", "31–60", "61–90", "Over 90 days", "Unpaid since"].map((h) => <th key={h} className={`border-b border-neutral-200 px-2 py-1.5 ${h === "Vendor" || h === "Temple" ? "" : "text-right"}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="tabular-nums">
          {v.rows.map((r) => (
            <tr key={`${r.entity}-${r.supplierId}`}>
              <td className="border-b border-neutral-100 px-2 py-1.5">{r.name}</td>
              {multi && <td className="border-b border-neutral-100 px-2 py-1.5 text-neutral-600">{r.entity}</td>}
              <td className="border-b border-neutral-100 px-2 py-1.5 text-right font-semibold">{r.balance < 0 ? `${rs(-r.balance)} advance` : rs(r.balance)}</td>
              {r.buckets.map((b, i) => <td key={i} className={`border-b border-neutral-100 px-2 py-1.5 text-right ${i === 3 && b > 0 ? "text-red-700" : ""}`}>{b ? rs(b) : "–"}</td>)}
              <td className="border-b border-neutral-100 px-2 py-1.5 text-right">{r.oldest ? fmtDate(r.oldest) : "–"}</td>
            </tr>
          ))}
          <tr className="font-semibold"><td className="border-t-2 border-neutral-300 px-2 py-1.5" colSpan={multi ? 2 : 1}>Total</td><td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(total)}</td><td colSpan={5} className="border-t-2 border-neutral-300" /></tr>
        </tbody>
      </table>
      {v.rows.length === 0 && <p className="py-6 text-center text-sm text-neutral-500">Nothing owed to vendors.</p>}
      <p className="mt-3 text-xs text-neutral-500">To pay a vendor: Cash &amp; bank → Money paid → “Paying a vendor’s bill”. Payments clear the oldest bills first.</p>
    </div>
  );
}
