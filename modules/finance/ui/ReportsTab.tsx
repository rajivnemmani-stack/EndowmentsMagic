"use client";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { addDays, downloadFile, formatDay, itemNames, msg, toCsv, todayIST, useI18n, useJson } from "@/modules/platform/client";
import type { Statement } from "../types";
import { useSession } from "@/modules/identity/client";
import { rs, type Books } from "./AccountsScreen";
import { useAccountName, useNarration } from "./names";

type Kind = "ie" | "rp" | "bs" | "tb" | "ledger" | "vendors";
const REPORTS: { key: Kind; title: string; hint: string }[] = [
  { key: "ie", title: msg("Income & Expenditure"), hint: msg("Did we earn more than we spent?") },
  { key: "rp", title: msg("Receipts & Payments"), hint: msg("Cash and bank: what came in and went out") },
  { key: "bs", title: msg("Balance sheet"), hint: msg("What we own and owe on a date") },
  { key: "tb", title: msg("Trial balance"), hint: msg("Every account's balance (for the auditor)") },
  { key: "ledger", title: msg("Ledger / cash book"), hint: msg("Every entry of one account") },
  { key: "vendors", title: msg("Vendor outstanding"), hint: msg("Who we owe, and since when") },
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
  const { tr, lang, locale } = useI18n();
  const accName = useAccountName(books.accounts);
  const narration = useNarration(books.accounts);
  const againstOf = (a: string) => a.split(", ").map((x) => accName(x)).join(", ");
  const sp = useSearchParams();
  const { me } = useSession();
  const today = todayIST();
  const [kind, setKind] = useState<Kind>((REPORTS.find((r) => r.key === sp.get("report"))?.key ?? "ie") as Kind);
  const [from, setFrom] = useState(fyStart(today));
  const [to, setTo] = useState(today);
  const [scope, setScope] = useState<"active" | "all">("active");
  const [accountId, setAccountId] = useState(Number(sp.get("account")) || books.accounts.find((a) => a.systemKey === "cash_counter")?.id || 0);
  const many = (me?.entities.length ?? 0) > 1;

  const q = new URLSearchParams({ kind, from, to, scope: kind === "ledger" ? "active" : scope, ...(kind === "ledger" ? { accountId: String(accountId) } : {}) });
  // a new report starts blank rather than showing the previous one
  const { data, error: err } = useJson<Statement | Ledger | Vendors>(`/api/accounts/reports?${q}`, { reset: true });

  const presets = useMemo(() => {
    const fy = fyStart(today);
    const prevFy = `${+fy.slice(0, 4) - 1}-04-01`;
    const m = `${today.slice(0, 7)}-01`;
    const pm = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).toISOString().slice(0, 10);
    return [
      { label: msg("This FY"), from: fy, to: today },
      { label: msg("Last FY"), from: prevFy, to: addDays(fy, -1) },
      { label: msg("This month"), from: m, to: today },
      { label: msg("Last month"), from: pm, to: addDays(m, -1) },
    ];
  }, [today]);

  /** The server words the period in English; other languages are rebuilt from the dates picked. */
  const periodOf = (d: { period: string }) => (lang === "en" ? d.period : AS_ON.includes(kind) ? tr("as on {date}", { date: formatDay(to, locale) }) : `${formatDay(from, locale)} – ${formatDay(to, locale)}`);

  function exportCsv() {
    if (!data) return;
    const title = tr(REPORTS.find((r) => r.key === kind)!.title);
    if ("sections" in data) {
      const cols = data.entities.length > 1 ? [...data.entities.map((e) => tr(e.name)), tr("Total")] : [tr("Amount")];
      const rows: (string | number)[][] = [];
      for (const s of data.sections) {
        rows.push([tr(s.title), "", ...(data.entities.length > 1 ? [...s.values, s.total] : [s.total])]);
        for (const l of s.lines) rows.push([`  ${accName(l.name, l.code)}`, l.code, ...(data.entities.length > 1 ? [...l.values, l.total] : [l.total])]);
      }
      for (const f of data.footer) rows.push([tr(f.label), "", ...(data.entities.length > 1 ? [...f.values, f.total] : [f.total])]);
      downloadFile(`${title} ${periodOf(data)}.csv`, toCsv([tr("Particulars"), tr("Code"), ...cols], rows), "text/csv");
    } else if ("entries" in data) {
      downloadFile(`${tr("Ledger")} ${accName(data.account.name, data.account.code)} ${periodOf(data)}.csv`, toCsv(["Date", "Voucher", "Details", "Against", "Debit", "Credit", "Balance"].map((h) => tr(h)), [["", "", tr("Opening balance"), "", "", "", data.opening], ...data.entries.map((e) => [e.date, e.voucherNo, narration(e.narration), againstOf(e.against), e.debit || "", e.credit || "", e.balance])]), "text/csv");
    } else {
      downloadFile(`${tr("Vendor outstanding")} ${periodOf(data)}.csv`, toCsv(["Vendor", "Entity", "Owed", "0-30 days", "31-60", "61-90", "Over 90", "Oldest unpaid"].map((h) => tr(h)), data.rows.map((r) => [r.name, r.entity, r.balance, ...r.buckets, r.oldest ?? ""])), "text/csv");
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-3 p-4 print:p-0">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 print:hidden" role="radiogroup" aria-label={tr("Statement")}>
        {REPORTS.map((r) => (
          <button key={r.key} type="button" role="radio" aria-checked={kind === r.key} onClick={() => setKind(r.key)} data-testid={`report-${r.key}`}
            className={`rounded-lg border p-3 text-left text-sm ${kind === r.key ? "border-brand bg-orange-50" : "border-black/10 bg-white hover:bg-neutral-50"}`}>
            <div className="font-semibold">{tr(r.title)}</div>
            <div className="text-xs text-neutral-500">{tr(r.hint)}</div>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-black/10 bg-white p-3 text-sm print:hidden">
        {!AS_ON.includes(kind) && (
          <>
            <div className="flex gap-1">
              {presets.map((p) => (
                <button key={p.label} type="button" onClick={() => { setFrom(p.from); setTo(p.to); }} className={`rounded-full border px-3 py-1 text-xs ${from === p.from && to === p.to ? "border-neutral-800 bg-neutral-800 text-white" : "border-neutral-300"}`}>{tr(p.label)}</button>
              ))}
            </div>
            <label><span className="mb-1 block text-xs text-neutral-600">{tr("From")}</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
          </>
        )}
        <label><span className="mb-1 block text-xs text-neutral-600">{AS_ON.includes(kind) ? tr("As on") : tr("To")}</span><input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        {kind === "ledger" ? (
          <label><span className="mb-1 block text-xs text-neutral-600">{tr("Account")}</span>
            <select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} className="rounded border border-neutral-300 px-2 py-1" data-testid="ledger-account">
              {books.accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {itemNames(a, lang).primary}</option>)}
            </select>
          </label>
        ) : many && (
          <label><span className="mb-1 block text-xs text-neutral-600">{tr("Temples / entities")}</span>
            <select value={scope} onChange={(e) => setScope(e.target.value as "active" | "all")} className="rounded border border-neutral-300 px-2 py-1" data-testid="report-scope">
              <option value="active">{me ? tr(me.entity.name) : undefined}</option>
              <option value="all">{tr("All, side by side (consolidated)")}</option>
            </select>
          </label>
        )}
        <button type="button" onClick={exportCsv} className="ml-auto rounded border border-neutral-300 px-3 py-1.5">{tr("⬇ Excel (CSV)")}</button>
        <button type="button" onClick={() => window.print()} className="rounded border border-neutral-300 px-3 py-1.5">{tr("🖨 Print")}</button>
      </div>

      {err && <p role="alert" className="rounded bg-red-50 p-3 text-red-700">{tr(err)}</p>}
      <div className="rounded-lg border border-black/10 bg-white p-4 print:border-0 print:p-0">
        {!data ? (
          <div className="h-48 animate-pulse" />
        ) : "sections" in data ? (
          <StatementView s={data} accounts={books.accounts} period={periodOf(data)} orgName={scope === "all" ? tr("All temples / entities") : tr(orgName)} />
        ) : "entries" in data ? (
          <LedgerView l={data} accounts={books.accounts} period={periodOf(data)} orgName={tr(orgName)} />
        ) : (
          <VendorsView v={data} period={periodOf(data)} />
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

function StatementView({ s, accounts, period, orgName }: { s: Statement; accounts: Books["accounts"]; period: string; orgName: string }) {
  const { tr } = useI18n();
  const accName = useAccountName(accounts);
  const multi = s.entities.length > 1;
  const nums = (values: number[], total: number, cls = "") =>
    (multi ? [...values, total] : [total]).map((v, i) => (
      <td key={i} className={`px-3 py-1 text-right tabular-nums ${cls}`}>{Math.abs(v) < 0.005 ? "–" : v < 0 ? `(${rs(-v)})` : rs(v)}</td>
    ));
  return (
    <div data-testid="statement">
      <Heading title={tr(s.title)} orgName={orgName} period={period} />
      {s.balanced !== undefined && (
        <p className={`mb-2 text-center text-xs ${s.balanced ? "text-green-800" : "text-red-700"}`}>{s.balanced ? tr("✓ Balanced") : tr("⚠ Not balanced — please tell the administrator")}</p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          {multi && (
            <thead className="text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                <th className="px-3 py-1 text-left">{tr("Particulars")}</th>
                {s.entities.map((e) => <th key={e.id} className="px-3 py-1 text-right">{tr(e.name)}</th>)}
                <th className="px-3 py-1 text-right">{tr("Total")}</th>
              </tr>
            </thead>
          )}
          <tbody>
            {s.sections.map((sec) => (
              <SectionRows key={sec.title} sec={sec} nums={nums} accName={accName} />
            ))}
            {s.footer.map((f) => (
              <tr key={f.label} className={f.emphasis ? "bg-orange-50 font-semibold" : "font-semibold"}>
                <td className="border-t-2 border-neutral-300 px-3 py-2">{tr(f.label)}</td>
                {nums(f.values, f.total, "border-t-2 border-neutral-300 py-2")}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.kind === "ie" && <p className="mt-3 text-xs text-neutral-500">{tr("Income and expenditure of the period, including entries made automatically from sales, goods received and stock (at purchase cost). Figures in brackets are negative.")}</p>}
      {s.kind === "bs" && <p className="mt-3 text-xs text-neutral-500">{tr("The surplus to date is all income less all expenditure since the books began; it belongs to the general fund.")}</p>}
    </div>
  );
}

function SectionRows({ sec, nums, accName }: { sec: Statement["sections"][number]; nums: (v: number[], t: number, c?: string) => React.ReactNode; accName: (name: string, code?: string) => string }) {
  const { tr } = useI18n();
  const groups = [...new Set(sec.lines.map((l) => l.group))];
  return (
    <>
      <tr className="bg-neutral-50 font-semibold">
        <td className="px-3 py-1.5">{tr(sec.title)}</td>
        {sec.lines.length === 0 ? nums(sec.values, sec.total) : nums(sec.values.map(() => 0), 0, "text-transparent")}
      </tr>
      {groups.map((g) => (
        <GroupRows key={g} lines={sec.lines.filter((l) => l.group === g)} title={groups.length > 1 || g !== sec.title ? tr(g) : null} nums={nums} accName={accName} />
      ))}
      {sec.lines.length > 0 && (
        <tr className="font-medium">
          <td className="border-t border-neutral-200 px-3 py-1">{tr(`Total ${sec.title.toLowerCase()}`)}</td>
          {nums(sec.values, sec.total, "border-t border-neutral-200")}
        </tr>
      )}
    </>
  );
}

function GroupRows({ lines, title, nums, accName }: { lines: Statement["sections"][number]["lines"]; title: string | null; nums: (v: number[], t: number, c?: string) => React.ReactNode; accName: (name: string, code?: string) => string }) {
  return (
    <>
      {title && <tr><td colSpan={99} className="px-3 pt-1.5 text-xs uppercase tracking-wide text-neutral-500">{title}</td></tr>}
      {lines.map((l) => (
        <tr key={l.code}>
          <td className="px-3 py-1 pl-6"><span className="mr-2 font-mono text-xs text-neutral-400">{l.code}</span>{accName(l.name, l.code)}</td>
          {nums(l.values, l.total)}
        </tr>
      ))}
    </>
  );
}

function LedgerView({ l, accounts, period, orgName }: { l: Ledger; accounts: Books["accounts"]; period: string; orgName: string }) {
  const { tr, locale } = useI18n();
  const accName = useAccountName(accounts);
  const narration = useNarration(accounts);
  return (
    <div data-testid="ledger">
      <Heading title={`${l.account.code} ${accName(l.account.name, l.account.code)}`} orgName={orgName} period={period} />
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
          <tr>{["Date", "Voucher", "Details", "Against", "Debit", "Credit", "Balance"].map((h) => <th key={h} className={`border-b border-neutral-200 px-2 py-1.5 ${["Debit", "Credit", "Balance"].includes(h) ? "text-right" : ""}`}>{tr(h)}</th>)}</tr>
        </thead>
        <tbody className="tabular-nums">
          <tr className="font-medium"><td className="px-2 py-1" colSpan={6}>{tr("Opening balance")}</td><td className="px-2 py-1 text-right">{rs(l.opening)}</td></tr>
          {l.entries.map((e) => (
            <tr key={e.id} className={e.reversed ? "text-neutral-400" : ""}>
              <td className="whitespace-nowrap border-b border-neutral-100 px-2 py-1">{formatDay(e.date, locale)}</td>
              <td className="border-b border-neutral-100 px-2 py-1 font-mono text-xs">{e.voucherNo}</td>
              <td className="border-b border-neutral-100 px-2 py-1">{narration(e.narration)}{e.supplier && <span className="text-neutral-500"> · {e.supplier}</span>}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-xs text-neutral-600">{e.against.split(", ").map((x) => accName(x)).join(", ")}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-right">{e.debit ? rs(e.debit) : ""}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-right">{e.credit ? rs(e.credit) : ""}</td>
              <td className="border-b border-neutral-100 px-2 py-1 text-right">{rs(e.balance)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="border-t-2 border-neutral-300 px-2 py-1.5" colSpan={4}>{tr("Closing balance")}</td>
            <td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(l.totals.debit)}</td>
            <td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(l.totals.credit)}</td>
            <td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(l.closing)}</td>
          </tr>
        </tbody>
      </table>
      {l.entries.length === 0 && <p className="py-6 text-center text-sm text-neutral-500">{tr("No entries in this period.")}</p>}
    </div>
  );
}

function VendorsView({ v, period }: { v: Vendors; period: string }) {
  const { tr, locale } = useI18n();
  const total = v.rows.reduce((s, r) => s + r.balance, 0);
  const multi = new Set(v.rows.map((r) => r.entity)).size > 1;
  return (
    <div data-testid="vendors">
      <Heading title={tr("Vendor outstanding")} orgName="" period={period} />
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
          <tr>{["Vendor", ...(multi ? ["Temple"] : []), "We owe", "0–30 days", "31–60", "61–90", "Over 90 days", "Unpaid since"].map((h) => <th key={h} className={`border-b border-neutral-200 px-2 py-1.5 ${h === "Vendor" || h === "Temple" ? "" : "text-right"}`}>{tr(h)}</th>)}</tr>
        </thead>
        <tbody className="tabular-nums">
          {v.rows.map((r) => (
            <tr key={`${r.entity}-${r.supplierId}`}>
              <td className="border-b border-neutral-100 px-2 py-1.5">{r.name}</td>
              {multi && <td className="border-b border-neutral-100 px-2 py-1.5 text-neutral-600">{tr(r.entity)}</td>}
              <td className="border-b border-neutral-100 px-2 py-1.5 text-right font-semibold">{r.balance < 0 ? tr("{amount} advance", { amount: rs(-r.balance) }) : rs(r.balance)}</td>
              {r.buckets.map((b, i) => <td key={i} className={`border-b border-neutral-100 px-2 py-1.5 text-right ${i === 3 && b > 0 ? "text-red-700" : ""}`}>{b ? rs(b) : "–"}</td>)}
              <td className="border-b border-neutral-100 px-2 py-1.5 text-right">{r.oldest ? formatDay(r.oldest, locale) : "–"}</td>
            </tr>
          ))}
          <tr className="font-semibold"><td className="border-t-2 border-neutral-300 px-2 py-1.5" colSpan={multi ? 2 : 1}>{tr("Total")}</td><td className="border-t-2 border-neutral-300 px-2 py-1.5 text-right">{rs(total)}</td><td colSpan={5} className="border-t-2 border-neutral-300" /></tr>
        </tbody>
      </table>
      {v.rows.length === 0 && <p className="py-6 text-center text-sm text-neutral-500">{tr("Nothing owed to vendors.")}</p>}
      <p className="mt-3 text-xs text-neutral-500">{tr("To pay a vendor: Cash & bank → Money paid → “Paying a vendor’s bill”. Payments clear the oldest bills first.")}</p>
    </div>
  );
}
