"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useSession } from "@/modules/identity/client";
import { ClientsTab, type ClientDTO } from "@/modules/parties/client";
import { addDays, AuditLine, errorText, formatDay, formatRupees, inputClass, Labeled, msg, QueuedOffline, send, sentForApproval, todayIST, useI18n, useJson, whatsappText } from "@/modules/platform/client";
import { AGE_BUCKETS, dueLife, dueLifeText, type AgeBucket } from "../due-life";
import type { DueDirection, DueDTO, DueStatus } from "../types";
import { PaymentsDashboard } from "./PaymentsDashboard";

type Tab = "dashboard" | DueDirection | "clients";
interface Bundle {
  dues: DueDTO[];
  parties: { id: number; name: string; phone: string | null; active: boolean; creditDays: number }[];
  cashAccounts: { id: number; name: string }[];
  forAccounts: { id: number; name: string }[];
}
type Filter = "open" | "overdue" | "settled" | "cancelled" | "all";

const WORDS = {
  pay: { title: "To pay", party: msg("Vendor"), verb: msg("Pay"), done: msg("Paid"), newBill: msg("+ New bill to pay"), empty: msg("No bills to pay.") },
  receive: { title: "To receive", party: msg("Client"), verb: msg("Receive"), done: msg("Received"), newBill: msg("+ New amount to receive"), empty: msg("Nothing to receive.") },
} as const;
const STATUS: Record<DueStatus, { label: string; cls: string }> = {
  open: { label: msg("Open"), cls: "bg-sky-50 text-sky-800" },
  part_paid: { label: msg("Part paid"), cls: "bg-amber-50 text-amber-900" },
  settled: { label: msg("Settled"), cls: "bg-emerald-50 text-emerald-800" },
  cancelled: { label: msg("Cancelled"), cls: "bg-neutral-100 text-neutral-500" },
};
const BUCKET_CLS: Record<AgeBucket, string> = {
  not_due: "bg-emerald-500",
  due_soon: "bg-amber-400",
  overdue_30: "bg-orange-500",
  overdue_60: "bg-red-500",
  overdue_90: "bg-red-700",
  overdue_90_plus: "bg-red-900",
};
const isOpen = (d: DueDTO) => d.status === "open" || d.status === "part_paid";
const FILTER_LABEL: Record<Filter, string> = { open: msg("open"), overdue: msg("overdue"), settled: msg("settled"), cancelled: msg("cancelled"), all: msg("all") };

/**
 * Payments: what we must pay vendors and what clients must pay us, by due date. Each open due
 * shows its "due life" (term, days left or late, aging bucket); paying / receiving part or all of
 * it goes straight into the books. Cancelling or moving a due date needs the EO's approval.
 */
export function PaymentsScreen() {
  const { tr } = useI18n();
  const sp = useSearchParams();
  const router = useRouter();
  const tab: Tab = (["dashboard", "pay", "receive", "clients"] as const).find((t) => t === sp.get("tab")) ?? "dashboard";
  const go = (t: Tab) => router.replace(`/payments?tab=${t}`);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" className="flex gap-1 border-b border-neutral-200 bg-white px-4 pt-2 text-sm">
        {([["dashboard", msg("Dashboard")], ["receive", msg("To receive (Received)")], ["pay", msg("To pay (Paid)")], ["clients", msg("Clients")]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k)} data-testid={`pay-tab-${k}`}
            className={`rounded-t-md border-b-2 px-4 py-2 ${tab === k ? "border-brand font-semibold text-brand" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>
            {tr(label)}
          </button>
        ))}
      </div>
      {tab === "dashboard" ? <PaymentsDashboard /> : tab === "clients" ? <Clients /> : <Dues key={`${tab}${sp.get("q") ?? ""}${sp.get("filter") ?? ""}`} direction={tab} initialQ={sp.get("q") ?? ""} initialFilter={sp.get("filter")} />}
    </div>
  );
}

function Clients() {
  const { data, reload } = useJson<{ clients: ClientDTO[] }>("/api/clients");
  const clients = data?.clients ?? null;
  if (!clients) return <div className="flex-1 animate-pulse bg-neutral-50" />;
  return <div className="min-h-0 flex-1"><ClientsTab clients={clients} reload={reload} /></div>;
}

function Dues({ direction, initialQ, initialFilter }: { direction: DueDirection; initialQ: string; initialFilter: string | null }) {
  const w = WORDS[direction];
  const { tr, locale } = useI18n();
  const { can } = useSession();
  const edit = can("payments.edit");
  const today = todayIST();
  const { data, error: err, reload } = useJson<Bundle>(`/api/payments?direction=${direction}`);
  const [filter, setFilter] = useState<Filter>((["open", "overdue", "settled", "cancelled", "all"] as const).find((f) => f === initialFilter) ?? "open");
  const [q, setQ] = useState(initialQ);
  const [open, setOpen] = useState<number | "new" | null>(null);

  const rows = useMemo(() => {
    const list = data?.dues ?? [];
    const needle = q.trim().toLowerCase();
    return list.filter((d) => {
      const late = isOpen(d) && d.dueDate < today;
      const keep = filter === "all" || (filter === "open" && isOpen(d)) || (filter === "overdue" && late) || d.status === filter;
      return keep && (!needle || `${d.partyName} ${d.docNo} ${d.billNo ?? ""} ${d.description}`.toLowerCase().includes(needle));
    });
  }, [data, filter, q, today]);

  const totals = useMemo(() => {
    const openDues = (data?.dues ?? []).filter(isOpen);
    const sum = (l: DueDTO[]) => l.reduce((s, d) => s + d.balance, 0);
    const byBucket = new Map<AgeBucket, number>();
    for (const d of openDues) {
      const b = dueLife(d.billDate, d.dueDate, today).bucket;
      byBucket.set(b, (byBucket.get(b) ?? 0) + d.balance);
    }
    return {
      outstanding: sum(openDues),
      count: openDues.length,
      overdue: sum(openDues.filter((d) => d.dueDate < today)),
      overdueCount: openDues.filter((d) => d.dueDate < today).length,
      week: sum(openDues.filter((d) => d.dueDate >= today && d.dueDate <= addDays(today, 7))),
      byBucket,
    };
  }, [data, today]);

  if (err) return <p role="alert" className="m-6 rounded bg-red-50 px-3 py-2 text-red-700">{tr(err)}</p>;
  if (!data) return <div className="flex-1 animate-pulse bg-neutral-50" />;
  const current = typeof open === "number" ? data.dues.find((d) => d.id === open) : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col overflow-auto">
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3" data-testid="pay-tiles">
          <Tile label={direction === "pay" ? tr("Total to pay") : tr("Total to receive")} value={formatRupees(totals.outstanding)} note={tr("{n} open", { n: totals.count })} />
          <Tile label={tr("Overdue")} value={formatRupees(totals.overdue)} note={tr("{n} late", { n: totals.overdueCount })} tone={totals.overdue > 0 ? "bad" : undefined} />
          <Tile label={tr("Due in the next 7 days")} value={formatRupees(totals.week)} />
        </div>
        <div className="mx-4 mb-3 flex flex-wrap gap-2 text-xs" aria-label={tr("Aging")} data-testid="pay-aging">
          {AGE_BUCKETS.map((b) => (
            <span key={b.key} className="flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-1">
              <span className={`h-2 w-2 rounded-full ${BUCKET_CLS[b.key]}`} aria-hidden />
              {tr(b.label)}: <b className="tabular-nums">{formatRupees(totals.byBucket.get(b.key) ?? 0)}</b>
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-y border-neutral-200 bg-white px-4 py-2 text-sm">
          {(["open", "overdue", "settled", "cancelled", "all"] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
              className={`rounded-full px-3 py-1 capitalize ${filter === f ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200"}`}>
              {tr(FILTER_LABEL[f])}
            </button>
          ))}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={direction === "pay" ? tr("Search vendor, bill or due no…") : tr("Search client, bill or due no…")} className="ml-2 w-64 rounded border border-neutral-300 px-2 py-1" />
          {edit && <button type="button" onClick={() => setOpen("new")} className="ml-auto rounded bg-brand px-3 py-1.5 font-semibold text-white" data-testid="due-new">{tr(w.newBill)}</button>}
        </div>
        <table className="w-full border-separate border-spacing-0 bg-white text-sm" data-testid="dues-table">
          <thead className="sticky top-0 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              {[msg("Due date"), w.party, msg("For"), msg("Amount"), w.done, msg("Balance"), msg("Due life"), msg("Status")].map((h) => (
                <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${["Amount", w.done, "Balance"].includes(h) ? "text-right" : ""}`}>{tr(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const life = dueLife(d.billDate, d.dueDate, today);
              const c = "border-b border-neutral-100 px-3 py-2";
              return (
                <tr key={d.id} onClick={() => setOpen(d.id)} className={`cursor-pointer ${open === d.id ? "bg-orange-50" : "hover:bg-neutral-50"}`} data-testid={`due-row-${d.docNo}`}>
                  <td className={`${c} whitespace-nowrap`}>{formatDay(d.dueDate, locale)}<div className="font-mono text-xs text-neutral-400">{d.docNo}</div></td>
                  <td className={`${c} font-medium`}>{d.partyName}</td>
                  <td className={c}>{d.description}{d.billNo && <div className="text-xs text-neutral-500">{tr("Bill {no}", { no: d.billNo })}</div>}</td>
                  <td className={`${c} text-right tabular-nums`}>{formatRupees(d.amount)}</td>
                  <td className={`${c} text-right tabular-nums text-neutral-600`}>{d.paid ? formatRupees(d.paid) : "—"}</td>
                  <td className={`${c} text-right font-semibold tabular-nums`}>{formatRupees(d.balance)}</td>
                  <td className={`${c} w-48`}>{isOpen(d) ? <LifeBar life={life} /> : <span className="text-neutral-400">—</span>}</td>
                  <td className={c}><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[d.status].cls}`}>{tr(STATUS[d.status].label)}</span></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-neutral-500">{tr(w.empty)}</td></tr>}
          </tbody>
        </table>
      </section>
      {open === "new" && <NewDue direction={direction} data={data} onClose={() => setOpen(null)} onSaved={async (id) => { await reload(); setOpen(id); }} />}
      {current && <DueDetail key={current.id} due={current} data={data} edit={edit} onClose={() => setOpen(null)} reload={reload} />}
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "bad" }) {
  return (
    <div className={`rounded-lg border bg-white px-4 py-3 ${tone === "bad" ? "border-red-200" : "border-neutral-200"}`}>
      <div className="text-xs uppercase tracking-wide text-neutral-500">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-red-700" : "text-neutral-900"}`}>{value}</div>
      {note && <div className="text-xs text-neutral-500">{note}</div>}
    </div>
  );
}

/** Term used so far, with the days left / late in words. */
function LifeBar({ life }: { life: ReturnType<typeof dueLife> }) {
  const { tr } = useI18n();
  const late = life.daysLeft < 0;
  return (
    <div title={tr("{n}-day term", { n: life.termDays })}>
      <div className={`text-xs font-semibold ${late ? "text-red-700" : life.daysLeft <= 7 ? "text-amber-800" : "text-emerald-800"}`}>
        {late ? "⚠ " : ""}{tr(dueLifeText(life.daysLeft))}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-200" aria-hidden>
        <div className={`h-full ${BUCKET_CLS[life.bucket]}`} style={{ width: `${Math.round(life.used * 100)}%` }} />
      </div>
    </div>
  );
}

function NewDue({ direction, data, onClose, onSaved }: { direction: DueDirection; data: Bundle; onClose: () => void; onSaved: (id: number) => Promise<void> }) {
  const w = WORDS[direction];
  const { tr } = useI18n();
  const today = todayIST();
  const [f, setF] = useState({ partyId: 0, billNo: "", description: "", billDate: today, dueDate: addDays(today, 30), amount: "", accountId: direction === "pay" ? "" : String(data.forAccounts[0]?.id ?? "") });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const parties = data.parties.filter((p) => p.active);
  const pickParty = (id: number) => {
    const p = parties.find((x) => x.id === id);
    setF({ ...f, partyId: id, dueDate: p ? addDays(f.billDate, p.creditDays) : f.dueDate });
  };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!f.partyId) return setErr(direction === "pay" ? msg("Choose the vendor") : msg("Choose the client"));
    if (!(Number(f.amount) > 0)) return setErr(msg("Enter the amount"));
    if (f.dueDate < f.billDate) return setErr(msg("The due date can't be before the bill date"));
    setBusy(true);
    try {
      const r = await send<{ id: number }>("/api/payments", "POST", {
        direction, partyId: f.partyId, billNo: f.billNo || null, description: f.description, billDate: f.billDate, dueDate: f.dueDate, amount: Number(f.amount), accountId: f.accountId ? Number(f.accountId) : null,
      }, `${w.title}: ${f.description}`);
      await onSaved(r.id);
    } catch (x) {
      setErr(x instanceof QueuedOffline ? x.message : errorText(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside className="w-[26rem] shrink-0 overflow-auto border-l border-neutral-200 bg-white">
      <form onSubmit={save} className="space-y-3 p-4 text-sm" data-testid="due-form" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{direction === "pay" ? tr("New bill to pay") : tr("New amount to receive")}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Close")} className="text-neutral-400">×</button>
        </div>
        <Labeled label={`${tr(w.party)} *`}>
          <select value={f.partyId} onChange={(e) => pickParty(Number(e.target.value))} className={inputClass} name="party">
            <option value={0}>{tr("Choose…")}</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {direction === "receive" && parties.length === 0 && <span className="mt-1 block text-xs text-amber-700">{tr("Add the client first, under the Clients tab.")}</span>}
        </Labeled>
        <Labeled label={tr("What is it for? *")}><input required value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={inputClass} name="description" placeholder={direction === "pay" ? tr("e.g. Electricity bill, November") : tr("e.g. 500 laddus for wedding order")} /></Labeled>
        <Labeled label={direction === "pay" ? tr("Accounted as *") : tr("Income *")}>
          <select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })} className={inputClass} name="account">
            {direction === "pay" && <option value="">{tr("Goods already received (material receipt is in the books)")}</option>}
            {data.forAccounts.map((a) => <option key={a.id} value={a.id}>{tr(a.name)}</option>)}
          </select>
        </Labeled>
        <div className="grid grid-cols-2 gap-2">
          <Labeled label={direction === "pay" ? tr("Their bill no.") : tr("Our invoice no.")}><input value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} className={inputClass} /></Labeled>
          <Labeled label={tr("Amount (₹) *")}><input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${inputClass} text-right`} name="amount" /></Labeled>
          <Labeled label={tr("Bill date")}><input type="date" max={today} value={f.billDate} onChange={(e) => setF({ ...f, billDate: e.target.value })} className={inputClass} name="billDate" /></Labeled>
          <Labeled label={tr("Due date")}><input type="date" min={f.billDate} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} className={inputClass} name="dueDate" /></Labeled>
        </div>
        <p className="text-xs text-neutral-500">
          {tr("Term: {n} days.", { n: dueLife(f.billDate, f.dueDate, today).termDays })} {direction === "receive" ? tr("The amount is added to the client's account in the books.") : f.accountId ? tr("The amount is added to the vendor's account in the books.") : tr("Only tracked here — the material receipt already put it in the vendor's account.")}
        </p>
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-red-700">{tr(err)}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-1.5 font-semibold text-white disabled:opacity-50" data-testid="due-save">{tr("Save")}</button>
          <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-3 py-1.5">{tr("Cancel")}</button>
        </div>
      </form>
    </aside>
  );
}

function DueDetail({ due: d, data, edit, onClose, reload }: { due: DueDTO; data: Bundle; edit: boolean; onClose: () => void; reload: () => Promise<void> }) {
  const w = WORDS[d.direction];
  const { tr, locale } = useI18n();
  const today = todayIST();
  const life = dueLife(d.billDate, d.dueDate, today);
  const [pay, setPay] = useState({ amount: String(d.balance), paidOn: today, cashAccountId: String(data.cashAccounts[0]?.id ?? ""), instrumentRef: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const party = data.parties.find((p) => p.id === d.partyId);

  async function act(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ ok: true, text: done });
    } catch (x) {
      if (sentForApproval(x)) setMsg({ ok: true, text: tr(x.message) });
      else setMsg({ ok: false, text: tr(errorText(x)) });
    } finally {
      setBusy(false);
    }
  }
  const settle = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(pay.amount);
    if (!(amt > 0) || amt > d.balance) return setMsg({ ok: false, text: tr("Enter an amount up to {amount}", { amount: formatRupees(d.balance) }) });
    void act(() => send(`/api/payments/${d.id}/settle`, "POST", { amount: amt, paidOn: pay.paidOn, cashAccountId: Number(pay.cashAccountId), instrumentRef: pay.instrumentRef || null }, `${w.done} ${d.docNo}`), d.direction === "pay" ? tr("Paid {amount}.", { amount: formatRupees(amt) }) : tr("Received {amount}.", { amount: formatRupees(amt) }));
  };
  const moveDate = () => {
    const next = window.prompt(tr("New due date (YYYY-MM-DD):"), d.dueDate);
    if (!next || next === d.dueDate) return;
    const reason = window.prompt(tr("Why is the due date changing?")) ?? "";
    void act(() => send(`/api/payments/${d.id}/due-date`, "PUT", { dueDate: next, reason }, `Due date ${d.docNo}`), tr("Due date changed."));
  };
  const cancel = () => {
    const reason = window.prompt(tr("Cancel {no}? Its entry in the books is reversed.\n\nReason:", { no: d.docNo }));
    if (!reason?.trim()) return;
    void act(() => send(`/api/payments/${d.id}/cancel`, "POST", { reason }, `Cancel ${d.docNo}`), tr("Cancelled."));
  };
  const reminder = () =>
    whatsappText(
      tr("Namaskaram {name}, a gentle reminder: {amount} for \"{what}\"{bill} {when}. Thank you.", {
        name: d.partyName,
        amount: formatRupees(d.balance),
        what: d.description,
        bill: d.billNo ? ` (${tr("invoice {no}", { no: d.billNo })})` : "",
        when: life.daysLeft < 0 ? tr("was due on {date}", { date: formatDay(d.dueDate, locale) }) : tr("is due on {date}", { date: formatDay(d.dueDate, locale) }),
      }),
      party?.phone ?? undefined,
    );

  return (
    <aside className="w-[28rem] shrink-0 space-y-4 overflow-auto border-l border-neutral-200 bg-white p-4 text-sm" data-testid="due-detail">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{d.partyName}</h2>
          <div className="font-mono text-xs text-neutral-500">{d.docNo}{d.voucherNo && ` · ${tr("entry {no}", { no: d.voucherNo })}`}</div>
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Close")} className="text-neutral-400">×</button>
      </div>
      <dl className="grid grid-cols-3 gap-y-1.5">
        <dt className="text-neutral-500">{tr("For")}</dt><dd className="col-span-2">{d.description}{d.billNo && ` (${tr("bill {no}", { no: d.billNo })})`}</dd>
        <dt className="text-neutral-500">{tr("Accounted as")}</dt><dd className="col-span-2">{d.accountName ? tr(d.accountName) : d.direction === "receive" ? tr("Sale on a bill (already in the books)") : tr("Goods receipt (already in the books)")}</dd>
        <dt className="text-neutral-500">{tr("Bill date")}</dt><dd className="col-span-2">{formatDay(d.billDate, locale)}</dd>
        <dt className="text-neutral-500">{tr("Due date")}</dt><dd className="col-span-2">{formatDay(d.dueDate, locale)} <span className="text-neutral-500">({tr("{n}-day term", { n: life.termDays })})</span></dd>
        <dt className="text-neutral-500">{tr("Amount")}</dt><dd className="col-span-2 tabular-nums">{formatRupees(d.amount)}</dd>
        <dt className="text-neutral-500">{tr(w.done)}</dt><dd className="col-span-2 tabular-nums">{formatRupees(d.paid)}</dd>
        <dt className="text-neutral-500">{tr("Balance")}</dt><dd className="col-span-2 font-semibold tabular-nums" data-testid="due-balance">{formatRupees(d.balance)}</dd>
      </dl>
      {isOpen(d) && <LifeBar life={life} />}

      {d.payments.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{d.direction === "pay" ? tr("Paid so far") : tr("Received so far")}</h3>
          <ul className="divide-y divide-neutral-100 rounded border border-neutral-200">
            {d.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <span>{formatDay(p.paidOn, locale)} · {tr(p.cashAccount)}{p.instrumentRef && ` · ${p.instrumentRef}`}<span className="block font-mono text-xs text-neutral-400">{p.voucherNo} · {p.createdBy}</span></span>
                <b className="tabular-nums">{formatRupees(p.amount)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}

      {edit && isOpen(d) && (
        <form onSubmit={settle} className="space-y-2 rounded-lg bg-neutral-50 p-3" data-testid="settle-form">
          <h3 className="font-semibold">{d.direction === "pay" ? tr("Record a payment") : tr("Record money received")}</h3>
          <div className="grid grid-cols-2 gap-2">
            <Labeled label={tr("Amount (₹)")}><input value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${inputClass} text-right`} name="settleAmount" /></Labeled>
            <Labeled label={tr("Date")}><input type="date" max={today} min={d.billDate} value={pay.paidOn} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} className={inputClass} /></Labeled>
            <Labeled label={d.direction === "pay" ? tr("Paid from") : tr("Received into")}>
              <select value={pay.cashAccountId} onChange={(e) => setPay({ ...pay, cashAccountId: e.target.value })} className={inputClass}>
                {data.cashAccounts.map((a) => <option key={a.id} value={a.id}>{tr(a.name)}</option>)}
              </select>
            </Labeled>
            <Labeled label={tr("Cheque / UPI ref.")}><input value={pay.instrumentRef} onChange={(e) => setPay({ ...pay, instrumentRef: e.target.value })} className={inputClass} /></Labeled>
          </div>
          <button type="submit" disabled={busy} className="rounded bg-emerald-700 px-4 py-1.5 font-semibold text-white disabled:opacity-50" data-testid="settle-save">
            {tr(w.verb)} {Number(pay.amount) > 0 ? formatRupees(Number(pay.amount)) : ""}
          </button>
        </form>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded px-3 py-2 ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}

      <div className="flex flex-wrap gap-2">
        {d.direction === "receive" && isOpen(d) && (
          <button type="button" onClick={reminder} className="rounded border border-emerald-300 px-3 py-1.5 text-emerald-800 hover:bg-emerald-50">{tr("WhatsApp reminder")}</button>
        )}
        {edit && isOpen(d) && <button type="button" disabled={busy} onClick={moveDate} className="rounded border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50">{tr("Change due date")}</button>}
        {edit && d.status === "open" && <button type="button" disabled={busy} onClick={cancel} className="rounded border border-red-200 px-3 py-1.5 text-red-700 hover:bg-red-50">{tr("Cancel due")}</button>}
      </div>
      <AuditLine className="block text-xs text-neutral-500" createdBy={d.createdBy} createdAt={d.createdAt} updatedBy={d.updatedBy} updatedAt={d.updatedAt} />
    </aside>
  );
}
