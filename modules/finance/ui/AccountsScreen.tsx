"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useMemo, useState } from "react";
import { addDays, AuditLine, errorText, formatDay, formatRupees, itemNames, msg, type OrgDTO, QueuedOffline, Rich, send, sentForApproval, todayIST, useI18n, useJson } from "@/modules/platform/client";
import type { AccountDTO, VoucherDTO } from "../types";
import { RequirePermission, useSession } from "@/modules/identity/client";
import type { SupplierDTO } from "@/modules/parties/client";
import { useAccountName, useNarration } from "./names";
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
  { key: "money", label: msg("Cash & bank") },
  { key: "daybook", label: msg("Day book") },
  { key: "reports", label: msg("Statements") },
  { key: "chart", label: msg("Chart of accounts") },
];
export const rs = formatRupees;

const field = "w-full rounded border border-neutral-300 px-2 py-1.5";

function Accounts() {
  const { tr, locale } = useI18n();
  const sp = useSearchParams();
  const router = useRouter();
  const tab = (TABS.find((t) => t.key === sp.get("tab"))?.key ?? "money") as Tab;
  const { data: books, error: err, reload: load } = useJson<Books>("/api/accounts");
  const org = useJson<{ org: OrgDTO }>("/api/org").data?.org ?? null;

  return (
    <div className="flex flex-1 flex-col bg-neutral-50 print:bg-white">
      <div className="flex items-end gap-1 border-b border-neutral-200 bg-white px-4 pt-2 print:hidden" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => router.replace(`/accounts?tab=${t.key}`)} data-testid={`acc-tab-${t.key}`}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${tab === t.key ? "border-neutral-200 border-b-white bg-white font-semibold" : "border-transparent text-neutral-600"}`}>
            {tr(t.label)}
          </button>
        ))}
        {books?.lockedUpTo && <span className="mb-2 ml-auto text-xs text-neutral-500">{tr("🔒 Books locked up to {date}", { date: formatDay(books.lockedUpTo, locale) })}</span>}
      </div>
      {err && <p role="alert" className="m-4 rounded bg-red-50 p-3 text-red-700">{tr(err)}</p>}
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
  { key: "receipt", icon: "⬇", title: msg("Money received"), hint: msg("Hundi, donations, seva tickets, interest…"), perm: "accounts.post" },
  { key: "payment", icon: "⬆", title: msg("Money paid"), hint: msg("Pay a vendor, salaries, electricity…"), perm: "accounts.post" },
  { key: "contra", icon: "⇄", title: msg("Cash ↔ bank"), hint: msg("Deposit counter cash, withdraw cash"), perm: "accounts.post" },
  { key: "journal", icon: "✎", title: msg("Adjustment"), hint: msg("For the accountant: any balanced entry"), perm: "accounts.post" },
];

function MoneyTab({ books, reload }: { books: Books; reload: () => Promise<void> }) {
  const { can } = useSession();
  const { tr, lang } = useI18n();
  const [form, setForm] = useState<Form | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const today = todayIST();
  const week = useJson<{ vouchers: VoucherDTO[] }>(`/api/accounts/vouchers?from=${addDays(today, -6)}&to=${today}`);
  const loadRecent = week.reload;
  const recent = useMemo(() => [...(week.data?.vouchers ?? [])].reverse(), [week.data]);
  const cash = books.accounts.filter((a) => a.isCash && a.active);
  const owed = (books.balances[books.accounts.find((a) => a.systemKey === "creditors")?.code ?? ""] ?? 0) * -1;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4">
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label={tr("Balances today")}>
        {cash.map((a) => (
          <div key={a.id} className="rounded-lg border border-black/10 bg-white px-4 py-3">
            <div className="text-xs text-neutral-500">{itemNames(a, lang).primary}</div>
            <div className="mt-1 text-xl font-semibold tabular-nums">{rs(books.balances[a.code] ?? 0)}</div>
          </div>
        ))}
        <Link href="/accounts?tab=reports&report=vendors" className="rounded-lg border border-black/10 bg-white px-4 py-3 hover:bg-orange-50">
          <div className="text-xs text-neutral-500">{tr("Owed to vendors")}</div>
          <div className="mt-1 text-xl font-semibold tabular-nums">{rs(owed)}</div>
          <div className="text-xs text-brand">{tr("See who →")}</div>
        </Link>
      </section>

      {can("accounts.post") && (
        <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label={tr("Record money")}>
          {FORMS.map((f) => (
            <button key={f.key} type="button" onClick={() => setForm(f.key)} data-testid={`money-${f.key}`}
              className="rounded-lg border-2 border-transparent bg-white p-4 text-left shadow-sm ring-1 ring-black/10 hover:border-brand">
              <div className="text-2xl" aria-hidden>{f.icon}</div>
              <div className="mt-1 font-semibold">{tr(f.title)}</div>
              <div className="text-xs text-neutral-500">{tr(f.hint)}</div>
            </button>
          ))}
        </section>
      )}

      <section className="rounded-lg border border-black/10 bg-white">
        <h2 className="border-b border-neutral-100 px-4 py-2 text-sm font-semibold">{tr("Entries in the last 7 days")} <span className="font-normal text-neutral-500">{tr("— including automatic ones from sales, receipts and stock")}</span></h2>
        <VoucherTable accounts={books.accounts} vouchers={recent} open={open} setOpen={setOpen} onChanged={async () => { await loadRecent(); await reload(); }} />
      </section>
      <p className="text-xs text-neutral-500">
        {tr("Closing a sales day, receiving goods (bought or donated), using materials in production and writing off expired stock are entered in the books automatically.")}
        {" "}{tr("Entries are never edited or deleted — a wrong entry is cancelled with a reversing entry, so the audit trail stays complete.")}
      </p>
      {form && <MoneyForm kind={form} books={books} onClose={() => setForm(null)} onDone={async () => { setForm(null); await loadRecent(); await reload(); }} />}
    </div>
  );
}

function MoneyForm({ kind, books, onClose, onDone }: { kind: Form; books: Books; onClose: () => void; onDone: () => Promise<void> }) {
  const { tr, lang } = useI18n();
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
  const label = (a: AccountDTO) => itemNames(a, lang).primary;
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
    if (kind === "payment" && f.payTo === "vendor" && !f.supplierId) return setErr(tr("Pick the vendor"));
    if (kind === "payment" && f.payTo === "expense" && !f.accountId) return setErr(tr("Pick what it was spent on"));
    if (kind === "receipt" && !f.accountId) return setErr(tr("Pick what the money is for"));
    setBusy(true);
    try {
      setDone(await send<{ id: number; voucherNo: string }>("/api/accounts/money", "POST", body, title));
    } catch (x) {
      if (x instanceof QueuedOffline) {
        setErr(tr("No internet — it is saved on this computer and will be entered when the connection is back."));
      } else setErr(tr(errorText(x)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={tr(title)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form onSubmit={submit} className="max-h-[92dvh] w-full max-w-xl space-y-3 overflow-auto rounded-lg bg-white p-5 shadow-xl" data-testid="money-form">
        <div className="flex items-center">
          <h2 className="text-lg font-semibold">{tr(title)}</h2>
          <button type="button" onClick={done ? () => void onDone() : onClose} aria-label={tr("Close")} className="ml-auto text-2xl text-neutral-400">×</button>
        </div>
        {done ? (
          <div className="space-y-3" role="status">
            <p className="rounded bg-emerald-50 p-3 text-emerald-900"><Rich text="✓ Entered as {no}." parts={{ no: <b>{done.voucherNo}</b> }} /></p>
            <div className="flex gap-2">
              <Link href={`/accounts/voucher/${done.id}`} target="_blank" className="rounded border border-neutral-300 px-3 py-1.5">{kind === "receipt" ? tr("🖨 Print receipt") : tr("🖨 Print voucher")}</Link>
              <button type="button" onClick={() => void onDone()} className="rounded bg-brand px-4 py-1.5 font-semibold text-white">{tr("Done")}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm"><span className="mb-1 block font-medium">{tr("Date")}</span>
                <input type="date" required max={today} min={books.lockedUpTo ? addDays(books.lockedUpTo, 1) : undefined} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={field} />
              </label>
              {kind !== "journal" && (
                <label className="text-sm"><span className="mb-1 block font-medium">{tr("Amount (₹)")}</span>
                  <input required autoFocus inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^0-9.]/g, "") })} className={`${field} text-right text-lg tabular-nums`} data-testid="money-amount" />
                </label>
              )}
            </div>

            {kind === "receipt" && (
              <>
                <label className="block text-sm"><span className="mb-1 block font-medium">{tr("What is the money for?")}</span>
                  <select value={f.accountId} onChange={(e) => setF({ ...f, accountId: Number(e.target.value) })} className={field} data-testid="money-account">
                    <option value={0}>{tr("— pick —")}</option>
                    {income.map((a) => <option key={a.id} value={a.id}>{label(a)}</option>)}
                  </select>
                </label>
                <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Received into")}</span>
                  <select value={f.cashAccountId} onChange={(e) => setF({ ...f, cashAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{label(a)}</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-sm"><span className="mb-1 block font-medium">{tr("From (name)")}{isDonation ? " *" : ""}</span>
                    <input required={isDonation} value={f.partyName} onChange={(e) => setF({ ...f, partyName: e.target.value })} className={field} placeholder={isDonation ? tr("Donor's name") : tr("optional")} />
                  </label>
                  {isDonation && (
                    <label className="text-sm"><span className="mb-1 block font-medium">PAN <span className="font-normal text-neutral-500">{tr("(for 80G)")}</span></span>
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
                      <input type="radio" checked={f.payTo === p} onChange={() => setF({ ...f, payTo: p })} /> {p === "vendor" ? tr("Paying a vendor's bill") : tr("An expense (salary, electricity…)")}
                    </label>
                  ))}
                </div>
                {f.payTo === "vendor" ? (
                  <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Vendor")}</span>
                    <select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: Number(e.target.value) })} className={field} data-testid="money-vendor">
                      <option value={0}>{tr("— pick —")}</option>
                      {books.vendors.filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </select>
                  </label>
                ) : (
                  <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Spent on")}</span>
                    <select value={f.accountId} onChange={(e) => setF({ ...f, accountId: Number(e.target.value) })} className={field} data-testid="money-account">
                      <option value={0}>{tr("— pick —")}</option>
                      {expense.map((a) => <option key={a.id} value={a.id}>{label(a)}</option>)}
                    </select>
                  </label>
                )}
                <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Paid from")}</span>
                  <select value={f.cashAccountId} onChange={(e) => setF({ ...f, cashAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{tr("{name} (balance {amount})", { name: label(a), amount: rs(books.balances[a.code] ?? 0) })}</option>)}
                  </select>
                </label>
                {f.payTo === "expense" && (
                  <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Paid to (name)")}</span>
                    <input value={f.partyName} onChange={(e) => setF({ ...f, partyName: e.target.value })} className={field} placeholder={tr("optional")} />
                  </label>
                )}
              </>
            )}

            {kind === "contra" && (
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm"><span className="mb-1 block font-medium">{tr("From")}</span>
                  <select value={f.fromAccountId} onChange={(e) => setF({ ...f, fromAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{label(a)}</option>)}
                  </select>
                </label>
                <label className="text-sm"><span className="mb-1 block font-medium">{tr("To")}</span>
                  <select value={f.toAccountId} onChange={(e) => setF({ ...f, toAccountId: Number(e.target.value) })} className={field}>
                    {cash.map((a) => <option key={a.id} value={a.id}>{label(a)}</option>)}
                  </select>
                </label>
              </div>
            )}

            {kind === "journal" && (
              <div>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-neutral-500"><tr><th>{tr("Account")}</th><th className="w-28 text-right">{tr("Debit")}</th><th className="w-28 text-right">{tr("Credit")}</th></tr></thead>
                  <tbody>
                    {lines.map((l, i) => (
                      <tr key={i}>
                        <td className="py-1 pr-2">
                          <select value={l.accountId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, accountId: Number(e.target.value) } : x)))} className={field}>
                            <option value={0}>—</option>
                            {books.accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.code} {label(a)}</option>)}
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
                      <td className="py-1"><button type="button" onClick={() => setLines([...lines, { accountId: 0, debit: "", credit: "" }])} className="text-brand underline">{tr("+ line")}</button></td>
                      <td className="text-right tabular-nums">{rs(dr)}</td>
                      <td className="text-right tabular-nums">{rs(cr)}</td>
                    </tr>
                  </tbody>
                </table>
                {Math.abs(dr - cr) >= 0.005 && <p className="text-xs text-amber-800">{tr("Debits and credits must be equal (difference {amount}).", { amount: rs(Math.abs(dr - cr)) })}</p>}
              </div>
            )}

            <label className="block text-sm"><span className="mb-1 block font-medium">{kind === "journal" ? tr("Why this adjustment") : tr("Details")}</span>
              <input required={kind !== "contra"} value={f.narration} onChange={(e) => setF({ ...f, narration: e.target.value })} className={field}
                placeholder={kind === "receipt" ? tr("e.g. Hundi counting of 1 Dec") : kind === "payment" ? tr("e.g. Ghee bill of November") : kind === "contra" ? tr("optional") : tr("e.g. correct the account of last month's entry")} />
            </label>
            {kind !== "journal" && (
              <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Cheque / UPI / transaction no.")} <span className="font-normal text-neutral-500">{tr("(optional)")}</span></span>
                <input value={f.instrumentRef} onChange={(e) => setF({ ...f, instrumentRef: e.target.value })} className={field} />
              </label>
            )}
            {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
            <div className="flex gap-2 pt-1">
              <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50" data-testid="money-save">{tr("Save")}</button>
              <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-4 py-2">{tr("Cancel")}</button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- vouchers

const SOURCE: Record<string, string> = { manual: msg("Entered"), sales_day: msg("Daily sales"), grn: msg("Goods received"), stock: msg("Stock"), due: msg("due") };

function VoucherTable({ accounts, vouchers, open, setOpen, onChanged }: { accounts: AccountDTO[]; vouchers: VoucherDTO[]; open: number | null; setOpen: (id: number | null) => void; onChanged: () => Promise<void> }) {
  const { can } = useSession();
  const { tr, locale, lang } = useI18n();
  const accName = useAccountName(accounts);
  const narration = useNarration(accounts);
  async function cancel(v: VoucherDTO) {
    const reason = window.prompt(tr("Cancel {no}? A reversing entry will be made. Reason:", { no: v.voucherNo }));
    if (!reason) return;
    try {
      await send(`/api/accounts/vouchers/${v.id}/reverse`, "POST", { reason }, `Reverse ${v.voucherNo}`);
      await onChanged();
    } catch (e) {
      if (!sentForApproval(e)) alert(tr(errorText(e)));
    }
  }
  if (!vouchers.length) return <p className="px-4 py-8 text-center text-sm text-neutral-500">{tr("No entries.")}</p>;
  return (
    <table className="w-full border-separate border-spacing-0 text-sm" data-testid="voucher-table">
      <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
        <tr>{["Date", "No.", "Details", "From", "Amount"].map((h) => <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${h === "Amount" ? "text-right" : ""}`}>{tr(h)}</th>)}</tr>
      </thead>
      <tbody>
        {vouchers.map((v) => (
          <Fragment key={v.id}>
            <tr onClick={() => setOpen(open === v.id ? null : v.id)} className={`cursor-pointer hover:bg-neutral-50 ${v.reversedById || v.reversesId ? "text-neutral-400" : ""}`}>
              <td className="border-b border-neutral-100 px-3 py-2 whitespace-nowrap">{formatDay(v.date, locale)}</td>
              <td className="border-b border-neutral-100 px-3 py-2 font-mono text-xs">{v.voucherNo}</td>
              <td className="border-b border-neutral-100 px-3 py-2">
                {narration(v.narration)}{v.partyName && <span className="text-neutral-500"> · {v.partyName}</span>}
                {v.reversedById && <span className="ml-2 rounded bg-neutral-100 px-1.5 text-xs">{tr("cancelled")}</span>}
              </td>
              <td className="border-b border-neutral-100 px-3 py-2 text-xs text-neutral-500">{SOURCE[v.source] ? tr(SOURCE[v.source]) : v.source}</td>
              <td className="border-b border-neutral-100 px-3 py-2 text-right tabular-nums">{rs(v.total)}</td>
            </tr>
            {open === v.id && (
              <tr>
                <td colSpan={5} className="border-b border-neutral-200 bg-neutral-50 px-6 py-3">
                  <table className="w-full max-w-2xl text-xs">
                    <thead className="text-left text-neutral-500"><tr><th>{tr("Account")}</th><th className="text-right">{tr("Debit")}</th><th className="text-right">{tr("Credit")}</th></tr></thead>
                    <tbody>
                      {v.lines.map((l, i) => (
                        <tr key={i}>
                          <td className="py-0.5">{l.code} {accName(l.account, l.code)}{l.supplier && <span className="text-neutral-500"> — {l.supplier}</span>}</td>
                          <td className="py-0.5 text-right tabular-nums">{l.debit ? rs(l.debit) : ""}</td>
                          <td className="py-0.5 text-right tabular-nums">{l.credit ? rs(l.credit) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-2 flex items-center gap-3 text-xs">
                    <span className="text-neutral-500">{tr("by {name} on {date}", { name: v.createdBy, date: (lang === "en" ? new Date(v.createdAt).toLocaleString(locale) : new Date(v.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })) })}{v.sourceRef && ` · ${tr("ref {ref}", { ref: v.sourceRef })}`}{v.instrumentRef && ` · ${v.instrumentRef}`}</span>
                    <Link href={`/accounts/voucher/${v.id}`} target="_blank" className="ml-auto text-brand underline">{tr("Print")}</Link>
                    {can("accounts.post") && v.source === "manual" && !v.reversedById && !v.reversesId && (
                      <button type="button" onClick={() => void cancel(v)} className="text-red-700 underline">{tr("Cancel with a reversing entry")}</button>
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
  const { tr, lang } = useI18n();
  const today = todayIST();
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [accountId, setAccountId] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const { data, reload: load } = useJson<{ vouchers: VoucherDTO[] }>(`/api/accounts/vouchers?from=${from}&to=${to}${accountId ? `&accountId=${accountId}` : ""}`);
  const list = useMemo(() => (data ? [...data.vouchers].reverse() : null), [data]);
  const total = useMemo(() => (list ?? []).filter((v) => !v.reversedById && !v.reversesId).reduce((s, v) => s + v.total, 0), [list]);
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <div className="mb-3 flex flex-wrap items-end gap-3 text-sm">
        <label><span className="mb-1 block text-neutral-600">{tr("From")}</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        <label><span className="mb-1 block text-neutral-600">{tr("To")}</span><input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        <label><span className="mb-1 block text-neutral-600">{tr("Only entries touching")}</span>
          <select value={accountId} onChange={(e) => setAccountId(Number(e.target.value))} className="rounded border border-neutral-300 px-2 py-1">
            <option value={0}>{tr("All accounts")}</option>
            {books.accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {itemNames(a, lang).primary}</option>)}
          </select>
        </label>
        <span className="ml-auto text-neutral-600">{tr("{n} entries", { n: list?.length ?? 0 })} · {rs(total)}</span>
      </div>
      <div className="rounded-lg border border-black/10 bg-white">
        {list ? <VoucherTable accounts={books.accounts} vouchers={list} open={open} setOpen={setOpen} onChanged={async () => { await load(); await reload(); }} /> : <div className="h-40 animate-pulse" />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- chart of accounts & lock

const TYPE_LABEL = { asset: msg("Asset"), liability: msg("Liability"), fund: msg("Fund"), income: msg("Income"), expense: msg("Expenditure") } as const;

function ChartTab({ books, reload }: { books: Books; reload: () => Promise<void> }) {
  const { can } = useSession();
  const { tr, lang, locale } = useI18n();
  const edit = can("accounts.close");
  const [editing, setEditing] = useState<AccountDTO | "new" | null>(null);
  const [lock, setLock] = useState(books.lockedUpTo ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  async function saveLock(upTo: string | null) {
    // opening locked days is a change to closed books: it needs a reason (and approval)
    const opening = books.lockedUpTo !== null && (upTo === null || upTo < books.lockedUpTo);
    const reason = opening ? window.prompt(tr("Why do the locked days need to be opened?")) : null;
    if (opening && !reason?.trim()) return;
    try {
      await send("/api/accounts/lock", "POST", { upTo, reason }, opening ? "Unlock books" : "Lock books");
      setMsg(upTo ? tr("Locked up to {date}.", { date: formatDay(upTo, locale) }) : tr("Unlocked."));
      await reload();
    } catch (e) {
      if (sentForApproval(e)) {
        setLock(books.lockedUpTo ?? "");
        setMsg(tr(e.message));
      } else setMsg(tr(errorText(e)));
    }
  }
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4">
      {edit && (
        <section className="flex flex-wrap items-end gap-3 rounded-lg border border-black/10 bg-white p-4 text-sm">
          <div className="min-w-64 flex-1">
            <h2 className="font-semibold">{tr("Lock the books")}</h2>
            <p className="text-xs text-neutral-500">{tr("After a month is checked (e.g. by the auditor), lock it: nobody can add entries on or before that date.")}</p>
          </div>
          <input type="date" value={lock} max={addDays(todayIST(), -1)} onChange={(e) => setLock(e.target.value)} className="rounded border border-neutral-300 px-2 py-1.5" aria-label={tr("Lock up to")} />
          <button type="button" disabled={!lock} onClick={() => void saveLock(lock)} className="rounded bg-brand px-3 py-1.5 font-semibold text-white disabled:opacity-40">{tr("🔒 Lock up to this date")}</button>
          {books.lockedUpTo && <button type="button" onClick={() => void saveLock(null)} className="rounded border border-neutral-300 px-3 py-1.5">{tr("Unlock")}</button>}
          {msg && <p role="status" className="w-full text-xs text-neutral-700">{msg}</p>}
        </section>
      )}
      <section className="rounded-lg border border-black/10 bg-white">
        <div className="flex items-center border-b border-neutral-100 px-4 py-2">
          <h2 className="text-sm font-semibold">{tr("Chart of accounts")}</h2>
          {edit && <button type="button" onClick={() => setEditing("new")} className="ml-auto rounded bg-brand px-3 py-1 text-sm font-semibold text-white">{tr("+ Account")}</button>}
        </div>
        <table className="w-full border-separate border-spacing-0 text-sm" data-testid="chart-table">
          <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr>{["Code", "Account", "Type", "Shown under", "Balance today", ""].map((h) => <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${h === "Balance today" ? "text-right" : ""}`}>{h && tr(h)}</th>)}</tr>
          </thead>
          <tbody>
            {books.accounts.map((a) => (
              <tr key={a.id} className={a.active ? "" : "text-neutral-400"}>
                <td className="border-b border-neutral-100 px-3 py-1.5 font-mono text-xs">{a.code}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5">{lang !== "en" && !a.nameLocal ? tr(a.name) : itemNames(a, lang).primary}{itemNames(a, lang).secondary && <span className="ml-2 text-xs text-neutral-500">{itemNames(a, lang).secondary}</span>}{a.systemKey && <span className="ml-2 rounded bg-neutral-100 px-1 text-[10px] text-neutral-500" title={tr("Used by automatic entries")}>{tr("auto")}</span>}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5">{tr(TYPE_LABEL[a.type])}{a.isCash && ` · ${tr("cash/bank")}`}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5 text-neutral-600">{tr(a.group)}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5 text-right tabular-nums">{rs(Math.abs(books.balances[a.code] ?? 0))}{(books.balances[a.code] ?? 0) !== 0 && <span className="ml-1 text-xs text-neutral-500">{(books.balances[a.code] ?? 0) > 0 ? "Dr" : "Cr"}</span>}</td>
                <td className="border-b border-neutral-100 px-3 py-1.5 text-right">
                  <Link href={`/accounts?tab=reports&report=ledger&account=${a.id}`} className="mr-3 text-xs text-brand underline">{tr("Ledger")}</Link>
                  {edit && <button type="button" onClick={() => setEditing(a)} className="text-xs underline">{tr("Edit")}</button>}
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
  const { tr, lang } = useI18n();
  const [f, setF] = useState({ code: account?.code ?? "", name: account?.name ?? "", nameLocal: account?.nameLocal ?? "", type: account?.type ?? "expense", group: account?.group ?? "Expenditure", isCash: account?.isCash ?? false, active: account?.active ?? true });
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await send(account ? `/api/accounts/${account.id}` : "/api/accounts", account ? "PUT" : "POST", { ...f, nameLocal: f.nameLocal || null }, `Save account ${f.name}`);
      await onSaved();
    } catch (x) {
      if (sentForApproval(x)) onClose();
      else setErr(tr(errorText(x)));
    }
  }
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form onSubmit={save} className="w-full max-w-md space-y-3 rounded-lg bg-white p-5 text-sm shadow-xl">
        <h2 className="text-lg font-semibold">{account ? tr("Edit {name}", { name: lang !== "en" && !account.nameLocal ? tr(account.name) : itemNames(account, lang).primary }) : tr("New account")}</h2>
        <div className="grid grid-cols-3 gap-3">
          <label><span className="mb-1 block font-medium">{tr("Code")}</span><input required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} className={`${field} font-mono`} placeholder="5205" /></label>
          <label className="col-span-2"><span className="mb-1 block font-medium">{tr("Type")}</span>
            <select value={f.type} disabled={!!account?.systemKey} onChange={(e) => setF({ ...f, type: e.target.value as AccountDTO["type"] })} className={field}>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}
            </select>
          </label>
        </div>
        <label className="block"><span className="mb-1 block font-medium">{tr("Name")}</span><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} /></label>
        <label className="block"><span className="mb-1 block font-medium">{tr("Name (Telugu)")}</span><input value={f.nameLocal} onChange={(e) => setF({ ...f, nameLocal: e.target.value })} className={field} /></label>
        <label className="block"><span className="mb-1 block font-medium">{tr("Shown under (heading)")}</span><input required value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })} className={field} /></label>
        {f.type === "asset" && <label className="flex items-center gap-2"><input type="checkbox" checked={f.isCash} onChange={(e) => setF({ ...f, isCash: e.target.checked })} /> {tr("This is a cash or bank account")}</label>}
        <label className="flex items-center gap-2"><input type="checkbox" disabled={!!account?.systemKey} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {tr("In use")}</label>
        {account && <AuditLine className="block text-xs text-neutral-500" updatedBy={account.updatedBy} updatedAt={account.updatedAt} />}
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-red-700">{err}</p>}
        <div className="flex gap-2">
          <button type="submit" className="rounded bg-brand px-4 py-1.5 font-semibold text-white">{tr("Save")}</button>
          <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-4 py-1.5">{tr("Cancel")}</button>
        </div>
      </form>
    </div>
  );
}
