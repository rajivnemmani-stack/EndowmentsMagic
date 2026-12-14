"use client";
import { useState } from "react";
import { useSession } from "@/modules/identity/client";
import { formatDay, formatDayShort, msg, send, todayIST, useI18n, useJson, whatsappText } from "@/modules/platform/client";
import { billMessage } from "../text";
import type { BillDTO } from "../types";
import type { Nav } from "./BillsScreen";
import { PromiseForm } from "./PromiseForm";
import { billLateness, type Lateness } from "@/modules/payments/client";
import { field, Field, LATENESS, Loading, moneyBtn, Notice, type Note, Pill, primaryBtn, qty, rs, secondaryBtn, Sheet, type Setup, useFailure } from "./kit";

type Status = "all" | "unpaid" | "late" | "paid" | "cancelled";
const STATUS: [Status, string][] = [["all", msg("All")], ["unpaid", msg("Unpaid")], ["late", msg("Late")], ["paid", msg("Paid")], ["cancelled", msg("Cancelled")]];

/**
 * Where a bill stands, in one word with its colour: paid, cancelled, or (unpaid) on time, late
 * (past the day promised, else the due date) or very late (more than twice the time asked for).
 */
export function billState(b: BillDTO, today: string): { label: string; tone: "green" | "amber" | "red" | "grey" | "blue"; late: Lateness | null } {
  if (b.status === "cancelled") return { label: msg("Cancelled"), tone: "grey", late: null };
  if (b.balance <= 0) return { label: msg("Paid"), tone: "green", late: null };
  const late = billLateness(b, today);
  if (late !== "on_time") return { ...LATENESS[late], late };
  return { label: b.received > 0 ? msg("Part paid") : msg("Unpaid"), tone: "grey", late };
}

/** Bills, newest first, by customer, date and state. */
export function BillsList({ nav, setup }: { nav: Nav; setup: Setup | null }) {
  const { tr, locale } = useI18n();
  const { can } = useSession();
  const today = todayIST();
  const [clientId, setClientId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const qs = new URLSearchParams({ ...(clientId && { clientId }), ...(from && { from }), ...(to && { to }), r: String(nav.rev) });
  const { data, error } = useJson<{ bills: BillDTO[] }>(`/api/bills?${qs}`);
  const shown = (data?.bills ?? []).filter((b) => {
    const s = billState(b, today);
    return status === "all" || (status === "unpaid" && b.status === "posted" && b.balance > 0) || (status === "late" && (s.late === "late" || s.late === "very_late")) || (status === "paid" && s.label === "Paid") || (status === "cancelled" && b.status === "cancelled");
  });
  const owed = shown.reduce((s, b) => s + b.balance, 0);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 p-3 sm:p-4" data-testid="bills-tab">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-[minmax(12rem,1fr)_10rem_10rem]">
          <div className="col-span-2 sm:col-span-1">
            <Field label={tr("Customer")}>
              <select value={clientId} onChange={(e) => setClientId(e.target.value)} className={field} name="billCustomer">
                <option value="">{tr("All customers")}</option>
                {(setup?.customers ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label={tr("From")}><input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className={field} name="from" /></Field>
          <Field label={tr("To")}><input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={field} name="to" /></Field>
        </div>
        {can("billing.edit") && (
          <button type="button" onClick={() => nav.go({ new: "bill", ...(clientId && { customer: clientId }) })} className={`${primaryBtn} w-full sm:w-auto`} data-testid="bills-new">+ {tr("New bill")}</button>
        )}
      </div>
      <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 text-sm sm:mx-0 sm:px-0" role="group" aria-label={tr("Show")}>
        {STATUS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)}
            className={`shrink-0 rounded-full px-3 py-1.5 ${status === k ? "bg-neutral-900 text-white" : "bg-white text-neutral-700 ring-1 ring-neutral-200 hover:bg-neutral-100"}`}>
            {tr(label)}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="flex justify-between px-1 text-xs text-neutral-500">
            <span>{shown.length === 1 ? tr("1 bill") : tr("{n} bills", { n: shown.length })}</span>
            {owed > 0 && <span>{tr("To receive {amount}", { amount: rs(owed) })}</span>}
          </div>
          <ul className="space-y-2" data-testid="bills-list">
            {shown.map((b) => {
              const st = billState(b, today);
              return (
                <li key={b.id}>
                  <button type="button" onClick={() => nav.go({ bill: b.id })} data-testid={`bill-row-${b.docNo}`}
                    className={`w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-left hover:border-neutral-300 hover:bg-neutral-50 sm:px-4 ${b.status === "cancelled" ? "opacity-60" : ""}`}>
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{b.clientName}</div>
                        <div className="text-xs text-neutral-500">{b.docNo} · {formatDay(b.billDate, locale)}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className={`font-semibold tabular-nums ${b.status === "cancelled" ? "line-through" : ""}`}>{rs(b.total)}</div>
                        <Pill tone={st.tone}>{tr(st.label)}</Pill>
                      </div>
                    </div>
                    {b.status === "posted" && (
                      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-neutral-600">
                        {b.received > b.fromAdvance && <span>{tr("Received {amount}", { amount: rs(b.received - b.fromAdvance) })}</span>}
                        {b.fromAdvance > 0 && <span>{tr("From their advance {amount}", { amount: rs(b.fromAdvance) })}</span>}
                        {b.balance > 0 && <span className="font-medium text-neutral-800">{tr("Balance {amount}", { amount: rs(b.balance) })}</span>}
                        {b.balance > 0 && <span>{tr("pay by {date}", { date: formatDayShort(b.dueDate, locale) })}</span>}
                        {b.promisedOn && b.balance > 0 && <span className="text-sky-800">{tr("promised {date}", { date: formatDayShort(b.promisedOn, locale) })}</span>}
                      </div>
                    )}
                  </button>
                </li>
              );
            })}
            {shown.length === 0 && <li className="rounded-xl border border-dashed border-neutral-300 px-4 py-10 text-center text-sm text-neutral-500">{tr("No bills here.")}</li>}
          </ul>
        </>
      )}
    </div>
  );
}

/** One bill: its lines, money received, WhatsApp, print, money for this bill only, cancel. */
export function BillSheet({ id, setup, nav, onClose }: { id: number; setup: Setup | null; nav: Nav; onClose: () => void }) {
  const { tr, locale, unitLabel } = useI18n();
  const { can, me } = useSession();
  const fail = useFailure();
  const today = todayIST();
  const { data, error, reload } = useJson<{ bill: BillDTO; earlier: number[]; advanceLeft: number }>(`/api/bills/${id}`);
  const [mode, setMode] = useState<"pay" | "cancel" | "promise" | null>(null);
  const [note, setNote] = useState<Note>(null);
  const b = data?.bill;
  const done = async (text: string) => {
    setMode(null);
    setNote({ ok: true, text });
    await reload();
    nav.refresh();
  };

  if (!b) return <Sheet title={tr("Bill")} onClose={onClose} testId="bill-sheet">{error ? <p role="alert" className="m-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p> : <Loading />}</Sheet>;
  const st = billState(b, today);
  const open = b.status === "posted" && b.balance > 0;
  const share = () => whatsappText(billMessage({ lines: b.lines, total: b.total, docNo: b.docNo, fromAdvance: b.fromAdvance, advanceLeft: data.advanceLeft }, data.earlier), b.clientPhone ?? undefined);
  const owedBefore = data.earlier.reduce((s, v) => s + v, 0);

  return (
    <Sheet title={tr("Bill {no}", { no: b.docNo })} sub={b.clientName} onClose={onClose} testId="bill-sheet"
      footer={
        b.status === "posted" && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={share} className={`${moneyBtn} flex-1 bg-[#128c4b]`} data-testid="bill-whatsapp">{tr("Send on WhatsApp")}</button>
            <button type="button" onClick={() => window.print()} className={`${secondaryBtn} flex-1 sm:flex-none`}>{tr("Print")}</button>
          </div>
        )
      }>
      <div className="space-y-4 p-4 print:p-0">
        <div className="hidden print:block">
          <div className="text-lg font-semibold">{me?.org.name}</div>
          <div className="text-sm">{tr("Bill {no}", { no: b.docNo })} · {formatDay(b.billDate, locale)}</div>
          <div className="mt-2 text-sm">{tr("To")}: <b>{b.clientName}</b>{b.clientPhone && ` · ${b.clientPhone}`}</div>
        </div>
        <div className="flex items-start justify-between gap-3 print:hidden">
          <div className="text-sm text-neutral-600">
            <div>{formatDay(b.billDate, locale)}</div>
            {b.status === "posted" && <div>{tr("Pay by {date}", { date: formatDay(b.dueDate, locale) })}</div>}
            {b.promisedOn && open && <div className="text-sky-800">{tr("Promised to pay on {date}", { date: formatDay(b.promisedOn, locale) })}</div>}
          </div>
          <Pill tone={st.tone}>{tr(st.label)}</Pill>
        </div>

        <table className="w-full text-sm" data-testid="bill-lines">
          <thead className="text-left text-xs text-neutral-500">
            <tr className="border-b border-neutral-200">
              <th className="py-1.5 font-medium">{tr("Item")}</th>
              <th className="py-1.5 text-right font-medium">{tr("Qty")}</th>
              <th className="py-1.5 text-right font-medium">{tr("Rate")}</th>
              <th className="py-1.5 text-right font-medium">{tr("Amount")}</th>
            </tr>
          </thead>
          <tbody>
            {b.lines.map((l) => (
              <tr key={l.itemId} className="border-b border-neutral-100 align-top">
                <td className="py-2 pr-2">
                  {tr(l.name)}
                  {l.listRate !== null && l.listRate !== l.rate && <div className="text-xs text-amber-800 print:hidden">{tr("their price {price}", { price: rs(l.listRate) })}</div>}
                </td>
                <td className="whitespace-nowrap py-2 text-right tabular-nums">{qty(l.qty)} {unitLabel(l.unit)}</td>
                <td className="py-2 text-right tabular-nums">{rs(l.rate)}</td>
                <td className="py-2 text-right tabular-nums">{rs(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={3} className="pt-2 text-right font-semibold">{tr("Total")}</td><td className="pt-2 text-right text-base font-semibold tabular-nums">{rs(b.total)}</td></tr>
          </tfoot>
        </table>

        {b.status === "posted" && (
          <dl className="grid grid-cols-2 gap-y-1 rounded-xl bg-neutral-50 px-3 py-2.5 text-sm print:bg-white print:px-0">
            {b.received > b.fromAdvance && <><dt className="text-neutral-600">{tr("Received")}</dt><dd className="text-right tabular-nums">{rs(b.received - b.fromAdvance)}</dd></>}
            {b.fromAdvance > 0 && <><dt className="text-neutral-600">{tr("From their advance")}</dt><dd className="text-right tabular-nums" data-testid="bill-from-advance">{rs(b.fromAdvance)}</dd></>}
            {b.received === 0 && <><dt className="text-neutral-600">{tr("Received")}</dt><dd className="text-right tabular-nums">{rs(0)}</dd></>}
            <dt className="font-semibold">{tr("Balance on this bill")}</dt><dd className="text-right font-semibold tabular-nums" data-testid="bill-balance">{rs(b.balance)}</dd>
            {owedBefore > 0 && <><dt className="text-neutral-600">{tr("Earlier bills not paid")}</dt><dd className="text-right tabular-nums">{rs(owedBefore)}</dd></>}
            {owedBefore > 0 && <><dt className="font-semibold">{tr("Total owed")}</dt><dd className="text-right font-semibold tabular-nums">{rs(owedBefore + b.balance)}</dd></>}
          </dl>
        )}
        {b.notes && <p className="text-sm text-neutral-600">{b.notes}</p>}
        {b.status === "cancelled" && (
          <p className="rounded-lg bg-neutral-100 px-3 py-2 text-sm text-neutral-700">{tr("Cancelled by {who}: {reason}", { who: b.cancelledBy ?? "", reason: b.cancelReason ?? "" })}</p>
        )}

        <Notice note={note} />

        {mode === "pay" && setup && b.dueId !== null && (
          <PayThisBill bill={b} setup={setup} onCancel={() => setMode(null)} onDone={(amt) => void done(tr("Received {amount}.", { amount: rs(amt) }))} onFail={(x) => setNote(fail(x))} />
        )}
        {mode === "promise" && b.dueId !== null && (
          <PromiseForm clientId={b.clientId} open={[]} only={b.dueId} current={b.promisedOn} onDone={(text) => done(text)} />
        )}
        {mode === "cancel" && <CancelBill bill={b} onCancel={() => setMode(null)} onDone={() => void done(tr("Bill cancelled. The goods are back in stock."))} onFail={(x) => setNote(fail(x))} />}

        {mode === null && (
          <div className="flex flex-wrap gap-2 print:hidden">
            {open && can("payments.edit") && b.dueId !== null && <button type="button" onClick={() => { setNote(null); setMode("pay"); }} className={moneyBtn} data-testid="bill-pay">{tr("Money received for this bill")}</button>}
            {open && can("payments.edit") && b.dueId !== null && <button type="button" onClick={() => { setNote(null); setMode("promise"); }} className={secondaryBtn} data-testid="bill-promise">{tr("Promise date")}</button>}
            <button type="button" onClick={() => nav.go({ customer: b.clientId, bill: null })} className={secondaryBtn}>{tr("Customer account")}</button>
            {/* what their advance paid goes back to it; money paid for the bill itself keeps it */}
            {b.status === "posted" && b.received === b.fromAdvance && can("billing.edit") && (
              <button type="button" onClick={() => { setNote(null); setMode("cancel"); }} className={`${secondaryBtn} border-red-200 text-red-700 hover:bg-red-50`} data-testid="bill-cancel">{tr("Cancel bill")}</button>
            )}
          </div>
        )}
        <p className="text-xs text-neutral-400 print:hidden">{tr("Made by {who}", { who: b.createdBy })}{b.source === "whatsapp" ? ` · ${tr("on WhatsApp")}` : ""}</p>
      </div>
    </Sheet>
  );
}

function PayThisBill({ bill, setup, onCancel, onDone, onFail }: { bill: BillDTO; setup: Setup; onCancel: () => void; onDone: (amount: number) => void; onFail: (x: unknown) => void }) {
  const { tr } = useI18n();
  const today = todayIST();
  const [f, setF] = useState({ amount: String(bill.balance), paidOn: today, cashAccountId: String(setup.cashAccounts[0]?.id ?? ""), ref: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(f.amount);
    if (!(amt > 0) || amt > bill.balance) return setErr(tr("Enter an amount up to {amount}", { amount: rs(bill.balance) }));
    setErr(null);
    setBusy(true);
    try {
      await send(`/api/payments/${bill.dueId}/settle`, "POST", { amount: amt, paidOn: f.paidOn, cashAccountId: Number(f.cashAccountId), instrumentRef: f.ref.trim() || null }, `Received ${bill.docNo}`);
      onDone(amt);
    } catch (x) {
      onFail(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3" data-testid="bill-pay-form">
      <h3 className="font-semibold">{tr("Money received for this bill")}</h3>
      <div className="grid grid-cols-2 gap-2">
        <Field label={tr("Amount (₹)")}><input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${field} text-right tabular-nums`} name="payAmount" autoFocus /></Field>
        <Field label={tr("Date")}><input type="date" max={today} min={bill.billDate} value={f.paidOn} onChange={(e) => setF({ ...f, paidOn: e.target.value })} className={field} /></Field>
        <Field label={tr("Received in")}>
          <select value={f.cashAccountId} onChange={(e) => setF({ ...f, cashAccountId: e.target.value })} className={field}>
            {setup.cashAccounts.map((a) => <option key={a.id} value={a.id}>{tr(a.name)}</option>)}
          </select>
        </Field>
        <Field label={tr("UPI / cheque ref.")}><input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} className={field} /></Field>
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className={`${moneyBtn} flex-1`} data-testid="bill-pay-save">{tr("Save")} {Number(f.amount) > 0 ? rs(Number(f.amount)) : ""}</button>
        <button type="button" onClick={onCancel} className={secondaryBtn}>{tr("Back")}</button>
      </div>
    </form>
  );
}

function CancelBill({ bill, onCancel, onDone, onFail }: { bill: BillDTO; onCancel: () => void; onDone: () => void; onFail: (x: unknown) => void }) {
  const { tr } = useI18n();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await send(`/api/bills/${bill.id}/cancel`, "POST", { reason: reason.trim() }, `Cancel ${bill.docNo}`);
      onDone();
    } catch (x) {
      onFail(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-3 rounded-xl border border-red-200 bg-red-50/40 p-3" data-testid="bill-cancel-form">
      <h3 className="font-semibold text-red-800">{tr("Cancel this bill?")}</h3>
      <p className="text-sm text-neutral-700">{tr("The goods go back into stock and {name} no longer owes {amount}.", { name: bill.clientName, amount: rs(bill.total) })}</p>
      <Field label={tr("Why? *")}><input required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} className={field} name="reason" placeholder={tr("e.g. wrong customer")} autoFocus /></Field>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || reason.trim().length < 3} className="flex-1 rounded-lg bg-red-700 px-4 py-2.5 font-semibold text-white disabled:opacity-50 sm:py-2" data-testid="bill-cancel-save">{tr("Cancel bill")}</button>
        <button type="button" onClick={onCancel} className={secondaryBtn}>{tr("Back")}</button>
      </div>
    </form>
  );
}
