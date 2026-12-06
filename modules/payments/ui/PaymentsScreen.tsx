"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSession } from "@/modules/identity/client";
import { ClientsTab, type ClientDTO } from "@/modules/parties/client";
import { addDays, AuditLine, errorText, formatRupees, QueuedOffline, send, sentForApproval, todayIST, whatsappText } from "@/modules/platform/client";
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
  pay: { title: "To pay", party: "Vendor", verb: "Pay", done: "Paid", newBill: "+ New bill to pay", empty: "No bills to pay." },
  receive: { title: "To receive", party: "Client", verb: "Receive", done: "Received", newBill: "+ New amount to receive", empty: "Nothing to receive." },
} as const;
const STATUS: Record<DueStatus, { label: string; cls: string }> = {
  open: { label: "Open", cls: "bg-sky-50 text-sky-800" },
  part_paid: { label: "Part paid", cls: "bg-amber-50 text-amber-900" },
  settled: { label: "Settled", cls: "bg-emerald-50 text-emerald-800" },
  cancelled: { label: "Cancelled", cls: "bg-neutral-100 text-neutral-500" },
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
const fmt = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/**
 * Payments: what we must pay vendors and what clients must pay us, by due date. Each open due
 * shows its "due life" (term, days left or late, aging bucket); paying / receiving part or all of
 * it goes straight into the books. Cancelling or moving a due date needs the EO's approval.
 */
export function PaymentsScreen() {
  const sp = useSearchParams();
  const router = useRouter();
  const tab: Tab = (["dashboard", "pay", "receive", "clients"] as const).find((t) => t === sp.get("tab")) ?? "dashboard";
  const go = (t: Tab) => router.replace(`/payments?tab=${t}`);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" className="flex gap-1 border-b border-neutral-200 bg-white px-4 pt-2 text-sm">
        {([["dashboard", "Dashboard"], ["receive", "To receive (Received)"], ["pay", "To pay (Paid)"], ["clients", "Clients"]] as const).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k)} data-testid={`pay-tab-${k}`}
            className={`rounded-t-md border-b-2 px-4 py-2 ${tab === k ? "border-brand font-semibold text-brand" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === "dashboard" ? <PaymentsDashboard /> : tab === "clients" ? <Clients /> : <Dues key={`${tab}${sp.get("q") ?? ""}${sp.get("filter") ?? ""}`} direction={tab} initialQ={sp.get("q") ?? ""} initialFilter={sp.get("filter")} />}
    </div>
  );
}

function Clients() {
  const [clients, setClients] = useState<ClientDTO[] | null>(null);
  const reload = useCallback(async () => {
    const r = await fetch("/api/clients", { cache: "no-store" });
    if (r.ok) setClients((await r.json()).clients);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void reload();
  }, [reload]);
  if (!clients) return <div className="flex-1 animate-pulse bg-neutral-50" />;
  return <div className="min-h-0 flex-1"><ClientsTab clients={clients} reload={reload} /></div>;
}

function Dues({ direction, initialQ, initialFilter }: { direction: DueDirection; initialQ: string; initialFilter: string | null }) {
  const w = WORDS[direction];
  const { can } = useSession();
  const edit = can("payments.edit");
  const today = todayIST();
  const [data, setData] = useState<Bundle | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>((["open", "overdue", "settled", "cancelled", "all"] as const).find((f) => f === initialFilter) ?? "open");
  const [q, setQ] = useState(initialQ);
  const [open, setOpen] = useState<number | "new" | null>(null);

  const reload = useCallback(async () => {
    const r = await fetch(`/api/payments?direction=${direction}`, { cache: "no-store" });
    const body = await r.json().catch(() => ({}));
    if (r.ok) setData(body);
    else setErr(body.message ?? "Could not load");
  }, [direction]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void reload();
  }, [reload]);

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

  if (err) return <p role="alert" className="m-6 rounded bg-red-50 px-3 py-2 text-red-700">{err}</p>;
  if (!data) return <div className="flex-1 animate-pulse bg-neutral-50" />;
  const current = typeof open === "number" ? data.dues.find((d) => d.id === open) : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col overflow-auto">
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3" data-testid="pay-tiles">
          <Tile label={`Total ${direction === "pay" ? "to pay" : "to receive"}`} value={formatRupees(totals.outstanding)} note={`${totals.count} open`} />
          <Tile label="Overdue" value={formatRupees(totals.overdue)} note={`${totals.overdueCount} late`} tone={totals.overdue > 0 ? "bad" : undefined} />
          <Tile label="Due in the next 7 days" value={formatRupees(totals.week)} />
        </div>
        <div className="mx-4 mb-3 flex flex-wrap gap-2 text-xs" aria-label="Aging" data-testid="pay-aging">
          {AGE_BUCKETS.map((b) => (
            <span key={b.key} className="flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-1">
              <span className={`h-2 w-2 rounded-full ${BUCKET_CLS[b.key]}`} aria-hidden />
              {b.label}: <b className="tabular-nums">{formatRupees(totals.byBucket.get(b.key) ?? 0)}</b>
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-y border-neutral-200 bg-white px-4 py-2 text-sm">
          {(["open", "overdue", "settled", "cancelled", "all"] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
              className={`rounded-full px-3 py-1 capitalize ${filter === f ? "bg-neutral-900 text-white" : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200"}`}>
              {f}
            </button>
          ))}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${w.party.toLowerCase()}, bill or due no…`} className="ml-2 w-64 rounded border border-neutral-300 px-2 py-1" />
          {edit && <button type="button" onClick={() => setOpen("new")} className="ml-auto rounded bg-brand px-3 py-1.5 font-semibold text-white" data-testid="due-new">{w.newBill}</button>}
        </div>
        <table className="w-full border-separate border-spacing-0 bg-white text-sm" data-testid="dues-table">
          <thead className="sticky top-0 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              {["Due date", w.party, "For", "Amount", w.done, "Balance", "Due life", "Status"].map((h) => (
                <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${["Amount", w.done, "Balance"].includes(h) ? "text-right" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const life = dueLife(d.billDate, d.dueDate, today);
              const c = "border-b border-neutral-100 px-3 py-2";
              return (
                <tr key={d.id} onClick={() => setOpen(d.id)} className={`cursor-pointer ${open === d.id ? "bg-orange-50" : "hover:bg-neutral-50"}`} data-testid={`due-row-${d.docNo}`}>
                  <td className={`${c} whitespace-nowrap`}>{fmt(d.dueDate)}<div className="font-mono text-xs text-neutral-400">{d.docNo}</div></td>
                  <td className={`${c} font-medium`}>{d.partyName}</td>
                  <td className={c}>{d.description}{d.billNo && <div className="text-xs text-neutral-500">Bill {d.billNo}</div>}</td>
                  <td className={`${c} text-right tabular-nums`}>{formatRupees(d.amount)}</td>
                  <td className={`${c} text-right tabular-nums text-neutral-600`}>{d.paid ? formatRupees(d.paid) : "—"}</td>
                  <td className={`${c} text-right font-semibold tabular-nums`}>{formatRupees(d.balance)}</td>
                  <td className={`${c} w-48`}>{isOpen(d) ? <LifeBar life={life} /> : <span className="text-neutral-400">—</span>}</td>
                  <td className={c}><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[d.status].cls}`}>{STATUS[d.status].label}</span></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={8} className="py-10 text-center text-neutral-500">{w.empty}</td></tr>}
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
  const late = life.daysLeft < 0;
  return (
    <div title={`${life.termDays}-day term`}>
      <div className={`text-xs font-semibold ${late ? "text-red-700" : life.daysLeft <= 7 ? "text-amber-800" : "text-emerald-800"}`}>
        {late ? "⚠ " : ""}{dueLifeText(life.daysLeft)}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-200" aria-hidden>
        <div className={`h-full ${BUCKET_CLS[life.bucket]}`} style={{ width: `${Math.round(life.used * 100)}%` }} />
      </div>
    </div>
  );
}

const field = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm";

function NewDue({ direction, data, onClose, onSaved }: { direction: DueDirection; data: Bundle; onClose: () => void; onSaved: (id: number) => Promise<void> }) {
  const w = WORDS[direction];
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
    if (!f.partyId) return setErr(`Choose the ${w.party.toLowerCase()}`);
    if (!(Number(f.amount) > 0)) return setErr("Enter the amount");
    if (f.dueDate < f.billDate) return setErr("The due date can't be before the bill date");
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
          <h2 className="font-semibold">{direction === "pay" ? "New bill to pay" : "New amount to receive"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-neutral-400">×</button>
        </div>
        <L label={`${w.party} *`}>
          <select value={f.partyId} onChange={(e) => pickParty(Number(e.target.value))} className={field} name="party">
            <option value={0}>Choose…</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {direction === "receive" && parties.length === 0 && <span className="mt-1 block text-xs text-amber-700">Add the client first, under the Clients tab.</span>}
        </L>
        <L label="What is it for? *"><input required value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={field} name="description" placeholder={direction === "pay" ? "e.g. Electricity bill, November" : "e.g. 500 laddus for wedding order"} /></L>
        <L label={direction === "pay" ? "Accounted as *" : "Income *"}>
          <select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })} className={field} name="account">
            {direction === "pay" && <option value="">Goods already received (material receipt is in the books)</option>}
            {data.forAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </L>
        <div className="grid grid-cols-2 gap-2">
          <L label={direction === "pay" ? "Their bill no." : "Our invoice no."}><input value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} className={field} /></L>
          <L label="Amount (₹) *"><input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${field} text-right`} name="amount" /></L>
          <L label="Bill date"><input type="date" max={today} value={f.billDate} onChange={(e) => setF({ ...f, billDate: e.target.value })} className={field} name="billDate" /></L>
          <L label="Due date"><input type="date" min={f.billDate} value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} className={field} name="dueDate" /></L>
        </div>
        <p className="text-xs text-neutral-500">
          Term: {dueLife(f.billDate, f.dueDate, today).termDays} days. {direction === "receive" ? "The amount is added to the client's account in the books." : f.accountId ? "The amount is added to the vendor's account in the books." : "Only tracked here — the material receipt already put it in the vendor's account."}
        </p>
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-red-700">{err}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-1.5 font-semibold text-white disabled:opacity-50" data-testid="due-save">Save</button>
          <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-3 py-1.5">Cancel</button>
        </div>
      </form>
    </aside>
  );
}

function DueDetail({ due: d, data, edit, onClose, reload }: { due: DueDTO; data: Bundle; edit: boolean; onClose: () => void; reload: () => Promise<void> }) {
  const w = WORDS[d.direction];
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
      if (sentForApproval(x)) setMsg({ ok: true, text: x.message });
      else setMsg({ ok: false, text: errorText(x) });
    } finally {
      setBusy(false);
    }
  }
  const settle = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(pay.amount);
    if (!(amt > 0) || amt > d.balance) return setMsg({ ok: false, text: `Enter an amount up to ${formatRupees(d.balance)}` });
    void act(() => send(`/api/payments/${d.id}/settle`, "POST", { amount: amt, paidOn: pay.paidOn, cashAccountId: Number(pay.cashAccountId), instrumentRef: pay.instrumentRef || null }, `${w.done} ${d.docNo}`), `${w.done} ${formatRupees(amt)}.`);
  };
  const moveDate = () => {
    const next = window.prompt("New due date (YYYY-MM-DD):", d.dueDate);
    if (!next || next === d.dueDate) return;
    const reason = window.prompt("Why is the due date changing?") ?? "";
    void act(() => send(`/api/payments/${d.id}/due-date`, "PUT", { dueDate: next, reason }, `Due date ${d.docNo}`), "Due date changed.");
  };
  const cancel = () => {
    const reason = window.prompt(`Cancel ${d.docNo}? Its entry in the books is reversed.\n\nReason:`);
    if (!reason?.trim()) return;
    void act(() => send(`/api/payments/${d.id}/cancel`, "POST", { reason }, `Cancel ${d.docNo}`), "Cancelled.");
  };
  const reminder = () =>
    whatsappText(
      `Namaskaram ${d.partyName}, a gentle reminder: ${formatRupees(d.balance)} for "${d.description}"${d.billNo ? ` (invoice ${d.billNo})` : ""} ${life.daysLeft < 0 ? `was due on ${fmt(d.dueDate)}` : `is due on ${fmt(d.dueDate)}`}. Thank you.`,
      party?.phone ?? undefined,
    );

  return (
    <aside className="w-[28rem] shrink-0 space-y-4 overflow-auto border-l border-neutral-200 bg-white p-4 text-sm" data-testid="due-detail">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{d.partyName}</h2>
          <div className="font-mono text-xs text-neutral-500">{d.docNo}{d.voucherNo && ` · entry ${d.voucherNo}`}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="text-neutral-400">×</button>
      </div>
      <dl className="grid grid-cols-3 gap-y-1.5">
        <dt className="text-neutral-500">For</dt><dd className="col-span-2">{d.description}{d.billNo && ` (bill ${d.billNo})`}</dd>
        <dt className="text-neutral-500">Accounted as</dt><dd className="col-span-2">{d.accountName ?? "Goods receipt (already in the books)"}</dd>
        <dt className="text-neutral-500">Bill date</dt><dd className="col-span-2">{fmt(d.billDate)}</dd>
        <dt className="text-neutral-500">Due date</dt><dd className="col-span-2">{fmt(d.dueDate)} <span className="text-neutral-500">({life.termDays}-day term)</span></dd>
        <dt className="text-neutral-500">Amount</dt><dd className="col-span-2 tabular-nums">{formatRupees(d.amount)}</dd>
        <dt className="text-neutral-500">{w.done}</dt><dd className="col-span-2 tabular-nums">{formatRupees(d.paid)}</dd>
        <dt className="text-neutral-500">Balance</dt><dd className="col-span-2 font-semibold tabular-nums" data-testid="due-balance">{formatRupees(d.balance)}</dd>
      </dl>
      {isOpen(d) && <LifeBar life={life} />}

      {d.payments.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{w.done} so far</h3>
          <ul className="divide-y divide-neutral-100 rounded border border-neutral-200">
            {d.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <span>{fmt(p.paidOn)} · {p.cashAccount}{p.instrumentRef && ` · ${p.instrumentRef}`}<span className="block font-mono text-xs text-neutral-400">{p.voucherNo} · {p.createdBy}</span></span>
                <b className="tabular-nums">{formatRupees(p.amount)}</b>
              </li>
            ))}
          </ul>
        </section>
      )}

      {edit && isOpen(d) && (
        <form onSubmit={settle} className="space-y-2 rounded-lg bg-neutral-50 p-3" data-testid="settle-form">
          <h3 className="font-semibold">{d.direction === "pay" ? "Record a payment" : "Record money received"}</h3>
          <div className="grid grid-cols-2 gap-2">
            <L label="Amount (₹)"><input value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${field} text-right`} name="settleAmount" /></L>
            <L label="Date"><input type="date" max={today} min={d.billDate} value={pay.paidOn} onChange={(e) => setPay({ ...pay, paidOn: e.target.value })} className={field} /></L>
            <L label={d.direction === "pay" ? "Paid from" : "Received into"}>
              <select value={pay.cashAccountId} onChange={(e) => setPay({ ...pay, cashAccountId: e.target.value })} className={field}>
                {data.cashAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </L>
            <L label="Cheque / UPI ref."><input value={pay.instrumentRef} onChange={(e) => setPay({ ...pay, instrumentRef: e.target.value })} className={field} /></L>
          </div>
          <button type="submit" disabled={busy} className="rounded bg-emerald-700 px-4 py-1.5 font-semibold text-white disabled:opacity-50" data-testid="settle-save">
            {w.verb} {Number(pay.amount) > 0 ? formatRupees(Number(pay.amount)) : ""}
          </button>
        </form>
      )}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded px-3 py-2 ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p>}

      <div className="flex flex-wrap gap-2">
        {d.direction === "receive" && isOpen(d) && (
          <button type="button" onClick={reminder} className="rounded border border-emerald-300 px-3 py-1.5 text-emerald-800 hover:bg-emerald-50">WhatsApp reminder</button>
        )}
        {edit && isOpen(d) && <button type="button" disabled={busy} onClick={moveDate} className="rounded border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50">Change due date</button>}
        {edit && d.status === "open" && <button type="button" disabled={busy} onClick={cancel} className="rounded border border-red-200 px-3 py-1.5 text-red-700 hover:bg-red-50">Cancel due</button>}
      </div>
      <AuditLine className="block text-xs text-neutral-500" createdBy={d.createdBy} createdAt={d.createdAt} updatedBy={d.updatedBy} updatedAt={d.updatedAt} />
    </aside>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-neutral-600">{label}</span>
      {children}
    </label>
  );
}
