"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { addDays, AuditLine, errorText, formatRupees, type OrgDTO, QueuedOffline, send, sentForApproval, todayIST } from "@/modules/platform/client";
import type { AccountDTO, VoucherDTO } from "../types";
import { RequirePermission, useSession } from "@/modules/identity/client";
import type { SupplierDTO } from "@/modules/parties/client";
import { ReportsTab } from "./ReportsTab";

/**
 * Accounts: today's cash & bank, the four money forms, the day book, statements and the chart
 * of accounts. Most entries are made automatically by sales, receipts and stock screens.
 */
export function AccountsScreen() {
  return (
    <RequirePermission permission="accounts.view">
      <Accounts />
    </RequirePermission>
  );
}

export type Books = { accounts: AccountDTO[]; balances: Record<string, number>; lockedUpTo: string | null; vendors: SupplierDTO[] };
type Tab = "money" | "daybook" | "reports" | "chart";
const TABS: { key: Tab; label: string }[] = [
  { key: "money", label: "Cash & bank" },
  { key: "daybook", label: "Day book" },
  { key: "reports", label: "Statements" },
  { key: "chart", label: "Chart of accounts" },
];
export const rs = formatRupees;
export const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const field = "w-full rounded border border-neutral-300 px-2 py-1.5";

function Accounts() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab = (TABS.find((t) => t.key === sp.get("tab"))?.key ?? "money") as Tab;
  const [books, setBooks] = useState<Books | null>(null);
  const [org, setOrg] = useState<OrgDTO | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/accounts");
    const b = await r.json();
    if (!r.ok) return setErr(b.message);
    setBooks(b);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
    void fetch("/api/org").then(async (r) => r.ok && setOrg((await r.json()).org));
  }, [load]);

  return (
    <div className="flex flex-1 flex-col bg-neutral-50 print:bg-white">
      <div className="flex items-end gap-1 border-b border-neutral-200 bg-white px-4 pt-2 print:hidden" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => router.replace(`/accounts?tab=${t.key}`)} data-testid={`acc-tab-${t.key}`}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${tab === t.key ? "border-neutral-200 border-b-white bg-white font-semibold" : "border-transparent text-neutral-600"}`}>
            {t.label}
          </button>
        ))}
        {books?.lockedUpTo && <span className="mb-2 ml-auto text-xs text-neutral-500">🔒 Books locked up to {fmtDate(books.lockedUpTo)}</span>}
      </div>
      {err && <p role="alert" className="m-4 rounded bg-red-50 p-3 text-red-700">{err}</p>}
      {!books ? (
        <div className="m-4 h-48 animate-pulse rounded bg-white" />
      ) : tab === "money" ? (
        <MoneyTab books={books} reload={load} />
      ) : tab === "daybook" ? (
        <DayBook books={books} reload={load} />
      ) : tab === "reports" ? (
        <ReportsTab books={books} orgName={org?.name ?? ""} />
      ) : (
        <ChartTab books={books} reload={load} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- cash & bank + the four forms

type Form = "receipt" | "payment" | "contra" | "journal";
const FORMS: { key: Form; icon: string; title: string; hint: string; perm: "accounts.post" }[] = [
  { key: "receipt", icon: "⬇", title: "Money received", hint: "Hundi, donations, seva tickets, interest…", perm: "accounts.post" },
  { key: "payment", icon: "⬆", title: "Money paid", hint: "Pay a vendor, salaries, electricity…", perm: "accounts.post" },
  { key: "contra", icon: "⇄", title: "Cash ↔ bank", hint: "Deposit counter cash, withdraw cash", perm: "accounts.post" },
  { key: "journal", icon: "✎", title: "Adjustment", hint: "For the accountant: any balanced entry", perm: "accounts.post" },
];

function MoneyTab({ books, reload }: { books: Books; reload: () => Promise<void> }) {
  const { can } = useSession();
  const [form, setForm] = useState<Form | null>(null);
  const [recent, setRecent] = useState<VoucherDTO[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const today = todayIST();
  const loadRecent = useCallback(async () => {
    const r = await fetch(`/api/accounts/vouchers?from=${addDays(today, -6)}&to=${today}`);
    if (r.ok) setRecent(((await r.json()).vouchers as VoucherDTO[]).reverse());
  }, [today]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void loadRecent();
  }, [loadRecent]);
  const cash = books.accounts.filter((a) => a.isCash && a.active);
  const owed = (books.balances[books.accounts.find((a) => a.systemKey === "creditors")?.code ?? ""] ?? 0) * -1;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Balances today">
        {cash.map((a) => (
          <div key={a.id} className="rounded-lg border border-black/10 bg-white px-4 py-3">
            <div className="text-xs text-neutral-500">{a.name}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{rs(books.balances[a.code] ?? 0)}</div>
          </div>
        ))}
        <Link href="/accounts?tab=reports&report=vendors" className="rounded-lg border border-black/10 bg-white px-4 py-3 hover:bg-orange-50">
          <div className="text-xs text-neutral-500">Owed to vendors</div>
          <div className="mt-1 text-xl font-semibold tabular-nums">{rs(owed)}</div>
          <div className="text-xs text-brand">See who →</div>
        </Link>
      </section>

      {can("accounts.post") && (
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Record money">
          {FORMS.map((f) => (
            <button key={f.key} type="button" onClick={() => setForm(f.key)} data-testid={`money-${f.key}`}
              className="rounded-lg border-2 border-transparent bg-white p-4 text-left shadow-sm ring-1 ring-black/10 hover:border-brand">
              <div className="text-2xl" aria-hidden>{f.icon}</div>
              <div className="mt-1 font-semibold">{f.title}</div>
              <div className="text-xs text-neutral-500">{f.hint}</div>
            </button>
          ))}
        </section>
      )}

      <section className="rounded-lg border border-black/10 bg-white">
        <h2 className="border-b border-neutral-100 px-4 py-2 text-sm font-semibold">Entries in the last 7 days <span className="font-normal text-neutral-500">— including automatic ones from sales, receipts and stock</span></h2>
        <VoucherTable vouchers={recent} open={open} setOpen={setOpen} onChanged={async () => { await loadRecent(); await reload(); }} />
      </section>
      <p className="text-xs text-neutral-500">
        Closing a sales day, receiving goods (bought or donated), using materials in production and writing off expired stock are entered in the books automatically.
        Entries are never edited or deleted — a wrong entry is cancelled with a reversing entry, so the audit trail stays complete.
      </p>
      {form && <MoneyForm kind={form} books={books} onClose={() => setForm(null)} onDone={async () => { setForm(null); await loadRecent(); await reload(); }} />}
    </div>
  );
}

function MoneyForm({ kind, books, onClose, onDone }: { kind: Form; books: Books; onClose: () => void; onDone: () => Promise<void> }) {
  const today = todayIST();
  const cash = books.accounts.filter((a) => a.isCash && a.active);
  const income = books.accounts.filter((a) => a.active && !a.isCash && (a.type === "income" || a.type === "fund" || a.type === "liability") && a.systemKey !== "sales" && a.systemKey !== "donations_kind" && a.systemKey !== "creditors");
  const expense = books.accounts.filter((a) => a.active && !a.isCash && (a.type === "expense" || a.type === "asset" || a.type === "liability") && !["consumed", "wastage", "stock_diff", "stock_raw", "stock_packing", "creditors"].includes(a.systemKey ?? ""));
  const [f, setF] = useState({
    date: today,
    cashAccountId: (kind === "receipt" ? cash.find((c) => c.systemKey === "cash_office") : cash.find((c) => c.systemKey === "bank"))?.id ?? cash[0]?.id ?? 0,
    accountId: kind === "receipt" ? (income.find((a) => a.systemKey === "hundi")?.id ?? 0) : 0,
    supplierId: 0,
    payTo: "vendor" as "vendor" | "expense",
    fromAccountId: cash.find((c) => c.systemKey === "cash_counter")?.id ?? 0,
    toAccountId: cash.find((c) => c.systemKey === "bank")?.id ?? 0,
    amount: "",
    narration: "",
    partyName: "",
    partyPan: "",
    instrumentRef: "",
  });
  const [lines, setLines] = useState([{ accountId: 0, debit: "", credit: "" }, { accountId: 0, debit: "", credit: "" }]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: number; voucherNo: string } | null>(null);
  const dr = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const cr = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const title = FORMS.find((x) => x.key === kind)!.title;
  const isDonation = kind === "receipt" && books.accounts.find((a) => a.id === f.accountId)?.systemKey === "donations";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const amount = Number(f.amount);
    const body =
      kind === "receipt" ? { kind, date: f.date, cashAccountId: f.cashAccountId, accountId: f.accountId, amount, narration: f.narration, partyName: f.partyName, partyPan: f.partyPan, instrumentRef: f.instrumentRef }
      : kind === "payment" ? { kind, date: f.date, cashAccountId: f.cashAccountId, ...(f.payTo === "vendor" ? { supplierId: f.supplierId || null } : { accountId: f.accountId || null }), amount, narration: f.narration, partyName: f.partyName, instrumentRef: f.instrumentRef }
      : kind === "contra" ? { kind, date: f.date, fromAccountId: f.fromAccountId, toAccountId: f.toAccountId, amount, narration: f.narration, instrumentRef: f.instrumentRef }
      : { kind, date: f.date, narration: f.narration, lines: lines.filter((l) => l.accountId).map((l) => ({ accountId: l.accountId, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 })) };
    if (kind === "payment" && f.payTo === "vendor" && !f.supplierId) return setErr("Pick the vendor");
    if (kind === "payment" && f.payTo === "expense" && !f.accountId) return setErr("Pick what it was spent on");
    if (kind === "receipt" && !f.accountId) return setErr("Pick what the money is for");
    setBusy(true);
    try {
      setDone(await send<{ id: number; voucherNo: string }>("/api/accounts/money", "POST", body, title));
    } catch (x) {
      if (x instanceof QueuedOffline) {
        setErr("No internet — it is saved on this computer and will be entered when the connection is back.");
      } else setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form onSubmit={submit} className="max-h-[92dvh] w-full max-w-xl space-y-3 overflow-auto rounded-lg bg-white p-5 shadow-xl" data-testid="money-form">
        <div className="flex items-center">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={done ? () => void onDone() : onClose} aria-label="Close" className="ml-auto text-2xl text-neutral-400">×</button>
        </div>
        {done ? (
          <div className="space-y-3" role="status">
            <p className="rounded bg-emerald-50 p-3 text-emerald-900">✓ Entered as <b>{done.voucherNo}</b>.</p>
            <div className="flex gap-2">
              <Link href={`/accounts/voucher/${done.id}`} target="_blank" className="rounded border border-neutral-300 px-3 py-1.5">🖨 Print {kind === "receipt" ? "receipt" : "voucher"}</Link>
              <button type="button" onClick={() => void onDone()} className="rounded bg-brand px-4 py-1.5 font-semibold text-white">Done</button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm"><span className="mb-1 block font-medium">Date</span>
                <input type="date" required max={today} min={books.lockedUpTo ? addDays(books.lockedUpTo, 1) : undefined} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={field} />
              </label>
              {kind !== "journal" && (
                <label className="text-sm"><span className="mb-1 block font-medium">Amount (₹)</span>
                  <input required autoFocus inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^0-9.]/g, "") })} className={`${field} text-right text-lg tabular-nums`} data-testid="money-amount" />
                </label>
              )}
            </div>

            {kind === "receipt" && (
              <>
                <label className="block text-sm"><span className="mb-1 block font-medium">What is the money for?</span>
                  <select value={f.accountId} onChange={(e) => setF({ ...f, accountId: Number(e.target.value) })} className={field} data-testid="money-account">
                    <option value={0}>— pick —</option>
                    {income.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="block text-sm"><span className="mb-1 block font-medium">Received into</span>
                  <select value={f.cashAccountId} onChange={(e) => setF({ ...f, cashAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-sm"><span className="mb-1 block font-medium">From (name){isDonation ? " *" : ""}</span>
                    <input required={isDonation} value={f.partyName} onChange={(e) => setF({ ...f, partyName: e.target.value })} className={field} placeholder={isDonation ? "Donor's name" : "optional"} />
                  </label>
                  {isDonation && (
                    <label className="text-sm"><span className="mb-1 block font-medium">PAN <span className="font-normal text-neutral-500">(for 80G)</span></span>
                      <input value={f.partyPan} onChange={(e) => setF({ ...f, partyPan: e.target.value.toUpperCase() })} maxLength={10} className={`${field} font-mono`} placeholder="ABCDE1234F" />
                    </label>
                  )}
                </div>
              </>
            )}

            {kind === "payment" && (
              <>
                <div className="flex gap-4 text-sm" role="radiogroup">
                  {(["vendor", "expense"] as const).map((p) => (
                    <label key={p} className="flex items-center gap-1.5">
                      <input type="radio" checked={f.payTo === p} onChange={() => setF({ ...f, payTo: p })} /> {p === "vendor" ? "Paying a vendor's bill" : "An expense (salary, electricity…)"}
                    </label>
                  ))}
                </div>
                {f.payTo === "vendor" ? (
                  <label className="block text-sm"><span className="mb-1 block font-medium">Vendor</span>
                    <select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: Number(e.target.value) })} className={field} data-testid="money-vendor">
                      <option value={0}>— pick —</option>
                      {books.vendors.filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <label className="block text-sm"><span className="mb-1 block font-medium">Spent on</span>
                    <select value={f.accountId} onChange={(e) => setF({ ...f, accountId: Number(e.target.value) })} className={field} data-testid="money-account">
                      <option value={0}>— pick —</option>
                      {expense.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </label>
                )}
                <label className="block text-sm"><span className="mb-1 block font-medium">Paid from</span>
                  <select value={f.cashAccountId} onChange={(e) => setF({ ...f, cashAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{a.name} (balance {rs(books.balances[a.code] ?? 0)})</option>)}
                  </select>
                </label>
                {f.payTo === "expense" && (
                  <label className="block text-sm"><span className="mb-1 block font-medium">Paid to (name)</span>
                    <input value={f.partyName} onChange={(e) => setF({ ...f, partyName: e.target.value })} className={field} placeholder="optional" />
                  </label>
                )}
              </>
            )}

            {kind === "contra" && (
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm"><span className="mb-1 block font-medium">From</span>
                  <select value={f.fromAccountId} onChange={(e) => setF({ ...f, fromAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="text-sm"><span className="mb-1 block font-medium">To</span>
                  <select value={f.toAccountId} onChange={(e) => setF({ ...f, toAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
              </div>
            )}

            {kind === "journal" && (
              <div>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-neutral-500"><tr><th>Account</th><th className="w-28 text-right">Debit</th><th className="w-28 text-right">Credit</th></tr></thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={i}>
                        <td className="py-1 pr-2">
                          <select value={l.accountId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, accountId: Number(e.target.value) } : x)))} className={field}>
                            <option value={0}>—</option>
                            {books.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                          </select>
                        </td>
                        {(["debit", "credit"] as const).map((side) => (
                          <td key={side} className="py-1 pl-1">
                            <input inputMode="decimal" value={l[side]} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, [side]: e.target.value.replace(/[^0-9.]/g, "") } : x)))} className={`${field} text-right tabular-nums`} />
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr className="text-xs">
                      <td className="py-1"><button type="button" onClick={() => setLines([...lines, { accountId: 0, debit: "", credit: "" }])} className="text-brand underline">+ line</button></td>
                      <td className="text-right tabular-nums">{rs(dr)}</td>
                      <td className="text-right tabular-nums">{rs(cr)}</td>
                    </tr>
                  </tbody>
                </table>
                {Math.abs(dr - cr) >= 0.005 && <p className="text-xs text-amber-800">Debits and credits must be equal (difference {rs(Math.abs(dr - cr))}).</p>}
              </div>
            )}

            <label className="block text-sm"><span className="mb-1 block font-medium">{kind === "journal" ? "Why this adjustment" : "Details"}</span>
              <input required={kind !== "contra"} value={f.narration} onChange={(e) => setF({ ...f, narration: e.target.value })} className={field}
                placeholder={kind === "receipt" ? "e.g. Hundi counting of 1 Dec" : kind === "payment" ? "e.g. Ghee bill of November" : kind === "contra" ? "optional" : "e.g. correct the account of last month's entry"} />
            </label>
            {kind !== "journal" && (
              <label className="block text-sm"><span className="mb-1 block font-medium">Cheque / UPI / transaction no. <span className="font-normal text-neutral-500">(optional)</span></span>
                <input value={f.instrumentRef} onChange={(e) => setF({ ...f, instrumentRef: e.target.value })} className={field} />
              </label>
            )}
            {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50" data-testid="money-save">Save</button>
              <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-4 py-2">Cancel</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- vouchers

const SOURCE: Record<string, string> = { manual: "Entered", sales_day: "Daily sales", grn: "Goods received", stock: "Stock" };

function VoucherTable({ vouchers, open, setOpen, onChanged }: { vouchers: VoucherDTO[]; open: number | null; setOpen: (id: number | null) => void; onChanged: () => Promise<void> }) {
  const { can } = useSession();
  async function cancel(v: VoucherDTO) {
    const reason = window.prompt(`Cancel ${v.voucherNo}? A reversing entry will be made. Reason:`);
    if (!reason) return;
    try {
      await send(`/api/accounts/vouchers/${v.id}/reverse`, "POST", { reason }, `Reverse ${v.voucherNo}`);
      await onChanged();
    } catch (e) {
      if (!sentForApproval(e)) alert(errorText(e));
    }
  }
  if (!vouchers.length) return <p className="px-4 py-8 text-center text-sm text-neutral-500">No entries.</p>;
  return (
    <table className="w-full border-separate border-spacing-0 text-sm" data-testid="voucher-table">
      <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
        <tr>{["Date", "No.", "Details", "From", "Amount"].map((h) => <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${h === "Amount" ? "text-right" : ""}`}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {vouchers.map((v) => (
          <Fragment key={v.id}>
            <tr onClick={() => setOpen(open === v.id ? null : v.id)} className={`cursor-pointer hover:bg-neutral-50 ${v.reversedById || v.reversesId ? "text-neutral-400" : ""}`}>
              <td className="border-b border-neutral-100 px-3 py-2 whitespace-nowrap">{fmtDate(v.date)}</td>
              <td className="border-b border-neutral-100 px-3 py-2 font-mono text-xs">{v.voucherNo}</td>
              <td className="border-b border-neutral-100 px-3 py-2">
                {v.narration}{v.partyName && <span className="text-neutral-500"> · {v.partyName}</span>}
                {v.reversedById && <span className="ml-2 rounded bg-neutral-100 px-1.5 text-xs">cancelled</span>}
              </td>
              <td className="border-b border-neutral-100 px-3 py-2 text-xs text-neutral-500">{SOURCE[v.source] ?? v.source}</td>
              <td className="border-b border-neutral-100 px-3 py-2 text-right tabular-nums">{rs(v.total)}</td>
            </tr>
            {open === v.id && (
              <tr>
                <td colSpan={5} className="border-b border-neutral-200 bg-neutral-50 px-6 py-3">
                  <table className="w-full max-w-2xl text-xs">
                    <thead className="text-left text-neutral-500"><tr><th>Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
                    <tbody>
                      {v.lines.map((l, i) => (
                        <tr key={i}>
                          <td className="py-0.5">{l.code} {l.account}{l.supplier && <span className="text-neutral-500"> — {l.supplier}</span>}</td>
                          <td className="py-0.5 text-right tabular-nums">{l.debit ? rs(l.debit) : ""}</td>
                          <td className="py-0.5 text-right tabular-nums">{l.credit ? rs(l.credit) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-2 flex items-center gap-3 text-xs">
                    <span className="text-neutral-500">by {v.createdBy} on {new Date(v.createdAt).toLocaleString("en-IN")}{v.sourceRef && ` · ref ${v.sourceRef}`}{v.instrumentRef && ` · ${v.instrumentRef}`}</span>
                    <Link href={`/accounts/voucher/${v.id}`} target="_blank" className="ml-auto text-brand underline">Print</Link>
                    {can("accounts.post") && v.source === "manual" && !v.reversedById && !v.reversesId && (
                      <button type="button" onClick={() => void cancel(v)} className="text-red-700 underline">Cancel with a reversing entry</button>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function DayBook({ books, reload }: { books: Books; reload: () => Promise<void> }) {
  const today = todayIST();
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [accountId, setAccountId] = useState(0);
  const [list, setList] = useState<VoucherDTO[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(async () => {
    const r = await fetch(`/api/accounts/vouchers?from=${from}&to=${to}${accountId ? `&accountId=${accountId}` : ""}`);
    if (r.ok) setList(((await r.json()).vouchers as VoucherDTO[]).reverse());
  }, [from, to, accountId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter change
    void load();
  }, [load]);
  const total = useMemo(() => (list ?? []).filter((v) => !v.reversedById && !v.reversesId).reduce((s, v) => s + v.total, 0), [list]);
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <div className="mb-3 flex flex-wrap items-end gap-3 text-sm">
        <label><span className="mb-1 block text-neutral-600">From</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        <label><span className="mb-1 block text-neutral-600">To</span><input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        <label><span className="mb-1 block text-neutral-600">Only entries touching</span>
          <select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} className="rounded border border-neutral-300 px-2 py-1">
            <option value={0}>All accounts</option>
            {books.accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
          </select>
        </label>
        <span className="ml-auto text-neutral-600">{list?.length ?? 0} entries · {rs(total)}</span>
      </div>
      <div className="rounded-lg border border-black/10 bg-white">
        {list ? <VoucherTable vouchers={list} open={open} setOpen={setOpen} onChanged={async () => { await load(); await reload(); }} /> : <div className="h-40 animate-pulse" />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- chart of accounts & lock

const TYPE_LABEL = { asset: "Asset", liability: "Liability", fund: "Fund", income: "Income", expense: "Expenditure" } as const;

function ChartTab({ books, reload }: { books: Books; reload: () => Promise<void> }) {
  const { can } = useSession();
  const edit = can("accounts.close");
  const [editing, setEditing] = useState<AccountDTO | "new" | null>(null);
  const [lock, setLock] = useState(books.lockedUpTo ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  async function saveLock(upTo: string | null) {
    // opening locked days is a change to closed books: it needs a reason (and approval)
    const opening = books.lockedUpTo !== null && (upTo === null || upTo < books.lockedUpTo);
    const reason = opening ? window.prompt("Why do the locked days need to be opened?") : null;
    if (opening && !reason?.trim()) return;
    try {
      await send("/api/accounts/lock", "POST", { upTo, reason }, opening ? "Unlock books" : "Lock books");
      setMsg(upTo ? `Locked up to ${fmtDate(upTo)}.` : "Unlocked.");
      await reload();
    } catch (e) {
      if (sentForApproval(e)) {
        setLock(books.lockedUpTo ?? "");
        setMsg(e.message);
      } else setMsg(errorText(e));
    }
  }
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4">
      {edit && (
        <section className="flex flex-wrap items-end gap-3 rounded-lg border border-black/10 bg-white p-4 text-sm">
          <div className="min-w-64 flex-1">
            <h2 className="font-semibold">Lock the books</h2>
            <p className="text-xs text-neutral-500">After a month is checked (e.g. by the auditor), lock it: nobody can add entries on or before that date.</p>
          </div>
          <input type="date" value={lock} max={addDays(todayIST(), -1)} onChange={(e) => setLock(e.target.value)} className="rounded border border-neutral-300 px-2 py-1.5" aria-label="Lock up to" />
          <button type="button" disabled={!lock} onClick={() => void saveLock(lock)} className="rounded bg-brand px-3 py-1.5 font-semibold text-white disabled:opacity-40">🔒 Lock up to this date</button>
          {books.lockedUpTo && <button type="button" onClick={() => void saveLock(null)} className="rounded border border-neutral-300 px-3 py-1.5">Unlock</button>}
          {msg && <p role="status" className="w-full text-xs text-neutral-700">{msg}</p>}
        </section>
      )}
      <section className="rounded-lg border border-black/10 bg-white">
        <div className="flex items-center border-b border-neutral-100 px-4 py-2">
          <h2 className="text-sm font-semibold">Chart of accounts</h2>
          {edit && <button type="button" onClick={() => setEditing("new")} className="ml-auto rounded bg-brand px-3 py-1 text-sm font-semibold text-white">+ Account</button>}
        </div>
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="chart-table">
          <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>{["Code", "Account", "Type", "Shown under", "Balance today", ""].map((h) => <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${h === "Balance today" ? "text-right" : ""}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {books.accounts.map((a) => (
              <tr key={a.id} className={a.active ? "" : "text-neutral-400"}>
                <td className="border-b border-neutral-100 px-3 py-1.5 font-mono text-xs">{a.code}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5">{a.name}{a.nameLocal && <span className="ml-2 text-xs text-neutral-500">{a.nameLocal}</span>}{a.systemKey && <span className="ml-2 rounded bg-neutral-100 px-1 text-[10px] text-neutral-500" title="Used by automatic entries">auto</span>}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5">{TYPE_LABEL[a.type]}{a.isCash && " · cash/bank"}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5 text-neutral-600">{a.group}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5 text-right tabular-nums">{rs(Math.abs(books.balances[a.code] ?? 0))}{(books.balances[a.code] ?? 0) !== 0 && <span className="ml-1 text-xs text-neutral-500">{(books.balances[a.code] ?? 0) > 0 ? "Dr" : "Cr"}</span>}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5 text-right">
                  <Link href={`/accounts?tab=reports&report=ledger&account=${a.id}`} className="mr-3 text-xs text-brand underline">Ledger</Link>
                  {edit && <button type="button" onClick={() => setEditing(a)} className="text-xs underline">Edit</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {editing && <AccountForm account={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); }} />}
    </div>
  );
}

function AccountForm({ account, onClose, onSaved }: { account: AccountDTO | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({ code: account?.code ?? "", name: account?.name ?? "", nameLocal: account?.nameLocal ?? "", type: account?.type ?? "expense", group: account?.group ?? "Expenditure", isCash: account?.isCash ?? false, active: account?.active ?? true });
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await send(account ? `/api/accounts/${account.id}` : "/api/accounts", account ? "PUT" : "POST", { ...f, nameLocal: f.nameLocal || null }, `Save account ${f.name}`);
      await onSaved();
    } catch (x) {
      if (sentForApproval(x)) onClose();
      else setErr(errorText(x));
    }
  }
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form onSubmit={save} className="w-full max-w-md space-y-3 rounded-lg bg-white p-5 text-sm shadow-xl">
        <h2 className="text-lg font-semibold">{account ? `Edit ${account.name}` : "New account"}</h2>
        <div className="grid grid-cols-3 gap-3">
          <label><span className="mb-1 block font-medium">Code</span><input required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} className={`${field} font-mono`} placeholder="5205" /></label>
          <label className="col-span-2"><span className="mb-1 block font-medium">Type</span>
            <select value={f.type} disabled={!!account?.systemKey} onChange={(e) => setF({ ...f, type: e.target.value as AccountDTO["type"] })} className={field}>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        <label className="block"><span className="mb-1 block font-medium">Name</span><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} /></label>
        <label className="block"><span className="mb-1 block font-medium">Name (Telugu)</span><input value={f.nameLocal} onChange={(e) => setF({ ...f, nameLocal: e.target.value })} className={field} /></label>
        <label className="block"><span className="mb-1 block font-medium">Shown under (heading)</span><input required value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} className={field} /></label>
        {f.type === "asset" && <label className="flex items-center gap-2"><input type="checkbox" checked={f.isCash} onChange={(e) => setF({ ...f, isCash: e.target.checked })} /> This is a cash or bank account</label>}
        <label className="flex items-center gap-2"><input type="checkbox" disabled={!!account?.systemKey} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> In use</label>
        {account && <AuditLine className="block text-xs text-neutral-500" updatedBy={account.updatedBy} updatedAt={account.updatedAt} />}
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-red-700">{err}</p>}
        <div className="flex gap-2">
          <button type="submit" className="rounded bg-brand px-4 py-1.5 font-semibold text-white">Save</button>
          <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-4 py-1.5">Cancel</button>
        </div>
      </form>
    </div>
  );
}
