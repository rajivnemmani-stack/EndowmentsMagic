"use client";
import { useState } from "react";
import { formatDayShort, send, todayIST, useI18n, useJson } from "@/modules/platform/client";
import type { CustomerRowDTO, CustomerStatementDTO } from "../types";
import { box, field, Field, Loading, moneyBtn, Notice, type Note, rs, Sheet, type Setup, useFailure } from "./kit";
import { CustomerPicker } from "./pickers";

type Open = CustomerStatementDTO["open"][number];

/** How a payment is spread: over the bills in this order, each up to its balance. */
export function spread(amount: number, bills: Open[]): { bill: Open; part: number }[] {
  let left = Math.round(amount * 100) / 100;
  const out: { bill: Open; part: number }[] = [];
  for (const b of bills) {
    if (left <= 0) break;
    const part = Math.min(left, b.balance);
    out.push({ bill: b, part });
    left = Math.round((left - part) * 100) / 100;
  }
  return out;
}

/**
 * Money from a customer: it goes to their oldest bills first, or to the bills ticked (in the order
 * shown). `customerId` null = pick the customer first.
 */
export function ReceiveMoney({ setup, customerId, onClose, onSaved }: { setup: Setup; customerId: number | null; onClose: () => void; onSaved: () => void }) {
  const { tr } = useI18n();
  const [client, setClient] = useState<CustomerRowDTO | null>(setup.customers.find((c) => c.id === customerId) ?? null);
  const groupName = (id: number | null) => setup.groups.find((g) => g.id === id)?.name ?? null;
  const owing = setup.customers.filter((c) => c.balance > 0);
  return (
    <Sheet title={tr("Money received")} sub={client?.name} onClose={onClose} testId="receive-money">
      {!client ? (
        <div className="space-y-2 p-4">
          <h3 className="text-sm font-semibold text-neutral-700">{tr("Who paid?")}</h3>
          {owing.length === 0 ? <p className="py-6 text-center text-sm text-neutral-500">{tr("Nobody owes you money.")}</p> : <CustomerPicker customers={owing} groupName={groupName} onPick={setClient} />}
        </div>
      ) : (
        <ReceiveForm key={client.id} setup={setup} client={client} onChange={customerId === null ? () => setClient(null) : undefined} onSaved={onSaved} />
      )}
    </Sheet>
  );
}

function ReceiveForm({ setup, client, onChange, onSaved }: { setup: Setup; client: CustomerRowDTO; onChange?: () => void; onSaved: () => void }) {
  const { tr, locale } = useI18n();
  const fail = useFailure();
  const today = todayIST();
  const { data, reload } = useJson<{ statement: CustomerStatementDTO }>(`/api/bills/customers/${client.id}`);
  const [f, setF] = useState({ amount: "", paidOn: today, cashAccountId: String(setup.cashAccounts[0]?.id ?? ""), ref: "" });
  const [chooseOn, setChoose] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading />;
  const st = data.statement;
  // ticking bills only means something while there are bills to tick
  const choose = chooseOn && st.open.length > 0;
  const order = choose ? st.open.filter((o) => picked.includes(o.dueId)) : st.open;
  const limit = order.reduce((s, o) => s + o.balance, 0);
  const amt = Number(f.amount);
  const plan = amt > 0 ? spread(amt, order) : [];
  // more than they owe: kept as their advance (not when he ticked bills: then it is for those)
  const extra = !choose && amt > limit + 0.001 ? Math.round((amt - limit) * 100) / 100 : 0;
  // nothing ticked yet: Save says to tick the bills instead
  const tooMuch = choose && picked.length > 0 && amt > limit + 0.001;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setNote(null);
    if (choose && !picked.length) return setNote({ ok: false, text: tr("Tick the bills this money is for") });
    if (!(amt > 0)) return setNote({ ok: false, text: tr("Enter the amount") });
    if (tooMuch) return setNote({ ok: false, text: tr("Enter an amount up to {amount}", { amount: rs(limit) }) });
    setBusy(true);
    try {
      const r = await send<{ applied: { docNo: string; old: boolean; amount: number }[]; advance: { docNo: string; amount: number } | null }>(
        `/api/bills/customers/${client.id}/receive`,
        "POST",
        { amount: amt, paidOn: f.paidOn, cashAccountId: Number(f.cashAccountId), instrumentRef: f.ref.trim() || null, dueIds: choose ? order.map((o) => o.dueId) : null, owedWas: choose ? null : Math.round(limit * 100) / 100 },
        `Money from ${client.name}`,
      );
      const applied = r?.applied ?? [];
      const kept = r?.advance ? tr("{amount} kept as their advance, for their next bill.", { amount: rs(r.advance.amount) }) : "";
      setNote({
        ok: true,
        text: applied.length
          ? `${tr("Received {amount} from {name}: {bills}.", { amount: rs(amt), name: client.name, bills: applied.map((a) => `${a.old ? tr("Old balance") : a.docNo} ${rs(a.amount)}`).join(", ") })}${kept ? ` ${kept}` : ""}`
          : `${tr("Received {amount} from {name}.", { amount: rs(amt), name: client.name })} ${kept}`,
      });
      setF({ ...f, amount: "", ref: "" });
      setPicked([]);
      setChoose(false);
      await reload();
      onSaved();
    } catch (x) {
      setNote(fail(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 p-4" data-testid="receive-form">
      <div className="flex items-start gap-3 rounded-xl bg-neutral-50 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{client.name}</div>
          <div className="text-sm text-neutral-600" data-testid="receive-owes">{st.advance > 0 ? tr("Paid ahead {amount}", { amount: rs(st.advance) }) : tr("Owes {amount}", { amount: rs(st.balance) })}</div>
        </div>
        {onChange && <button type="button" onClick={onChange} className="shrink-0 text-sm font-medium text-brand underline">{tr("Change")}</button>}
      </div>
      {st.open.length === 0 && <p className="text-sm text-neutral-600" data-testid="receive-nothing-owed">{tr("{name} owes nothing. Money you enter is kept as their advance, for their next bill.", { name: client.name })}</p>}
      {(
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <Field label={tr("Amount (₹)")}>
                <span className="flex gap-2">
                  <input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${box} min-w-0 flex-1 text-right text-lg font-semibold tabular-nums`} name="receiveAmount" autoFocus placeholder="0" />
                  <button type="button" onClick={() => setF({ ...f, amount: String(limit) })} disabled={limit <= 0} data-testid="paid-in-full"
                    className="shrink-0 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50">
                    {tr("Paid in full")}
                  </button>
                </span>
              </Field>
            </div>
            <Field label={tr("Date")}><input type="date" max={today} value={f.paidOn} onChange={(e) => setF({ ...f, paidOn: e.target.value })} className={field} name="paidOn" /></Field>
            <Field label={tr("Received in")}>
              <select value={f.cashAccountId} onChange={(e) => setF({ ...f, cashAccountId: e.target.value })} className={field}>
                {setup.cashAccounts.map((a) => <option key={a.id} value={a.id}>{tr(a.name)}</option>)}
              </select>
            </Field>
            <Field label={tr("UPI / cheque ref.")}><input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} className={field} /></Field>
          </div>

          {st.open.length > 0 && <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-neutral-700">{tr("Which bills does it pay?")}</legend>
            <div className="inline-flex rounded-lg border border-neutral-300 p-0.5 text-sm" role="group">
              <button type="button" aria-pressed={!choose} onClick={() => setChoose(false)} className={`rounded-md px-3 py-1.5 ${!choose ? "bg-neutral-900 font-semibold text-white" : "text-neutral-700"}`} data-testid="spread-oldest">{tr("Oldest first")}</button>
              <button type="button" aria-pressed={choose} onClick={() => setChoose(true)} className={`rounded-md px-3 py-1.5 ${choose ? "bg-neutral-900 font-semibold text-white" : "text-neutral-700"}`} data-testid="spread-choose">{tr("I'll choose")}</button>
            </div>
            <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200" data-testid="receive-bills">
              {st.open.map((o) => {
                const part = plan.find((p) => p.bill.dueId === o.dueId)?.part ?? 0;
                return (
                  <li key={o.dueId}>
                    <label className={`flex items-center gap-3 px-3 py-2.5 ${choose ? "cursor-pointer hover:bg-neutral-50" : ""}`}>
                      {choose && <input type="checkbox" className="h-5 w-5 shrink-0" checked={picked.includes(o.dueId)} onChange={(e) => setPicked(e.target.checked ? [...picked, o.dueId] : picked.filter((x) => x !== o.dueId))} aria-label={o.old ? tr("Old balance") : o.billNo} />}
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{o.old ? tr("Old balance") : o.billNo}</span>
                        <span className="block text-xs text-neutral-500">{formatDayShort(o.billDate, locale)} · {tr("balance {amount}", { amount: rs(o.balance) })}</span>
                      </span>
                      {part > 0 && <span className="shrink-0 text-sm font-semibold tabular-nums text-emerald-800">+{rs(part)}</span>}
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>}
          {tooMuch && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="receive-too-much">{tr("That is more than the bills you ticked ({amount}). Enter up to {amount}, or tick more bills.", { amount: rs(limit) })}</p>
          )}
          {extra > 0 && limit > 0 && (
            <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900" data-testid="receive-advance">{tr("That is {extra} more than they owe ({amount}). The {extra} is kept as their advance, for their next bill.", { extra: rs(extra), amount: rs(limit) })}</p>
          )}
          <button type="submit" disabled={busy || tooMuch} className={`${moneyBtn} w-full py-3 text-base disabled:opacity-50`} data-testid="receive-save">
            {amt > 0 && !tooMuch ? tr("Save {amount} received", { amount: rs(amt) }) : tr("Save")}
          </button>
        </>
      )}
      <Notice note={note} />
    </form>
  );
}
