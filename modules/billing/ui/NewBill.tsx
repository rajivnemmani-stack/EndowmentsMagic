"use client";
import { useState } from "react";
import { useBusiness, useSession } from "@/modules/identity/client";
import { addDays, ApiRejected, formatDay, send, todayIST, useI18n, useJson } from "@/modules/platform/client";
import type { CustomerRowDTO } from "../types";
import { field, Field, Notice, type Note, primaryBtn, qty as fmtQty, rs, secondaryBtn, Sheet, type Setup, useFailure } from "./kit";
import { CustomerPicker, ProductPicker } from "./pickers";

interface Line {
  itemId: number;
  qty: string;
  /** null = the customer's price */
  rate: string | null;
}
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const decimal = (s: string) => s.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");

/** Make a bill: customer, items and quantities; the rates come from the customer's price group. */
export function NewBill({ setup, customerId, onClose, onSaved }: { setup: Setup; customerId: number | null; onClose: () => void; onSaved: (id: number) => void }) {
  const { tr, locale, unitLabel } = useI18n();
  const fail = useFailure();
  const today = todayIST();
  const [client, setClient] = useState<CustomerRowDTO | null>(setup.customers.find((c) => c.id === customerId && c.active) ?? null);
  const [billDate, setBillDate] = useState(today);
  const [due, setDue] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  // a customer chosen before (from their page): go straight to the items
  const [adding, setAdding] = useState(client !== null);
  const [notes, setNotes] = useState("");
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const { trade } = useBusiness();
  const { can } = useSession();
  // more than the app's stock: a warning he can save past (he doesn't always know his stock).
  // It belongs to these lines and date; any change asks again.
  const [shortWarn, setShortWarn] = useState<{ sig: string; text: string } | null>(null);
  const { data: r } = useJson<{ rates: Record<number, number> }>(client ? `/api/bills/rates?clientId=${client.id}&date=${billDate}` : null, { reset: true });
  // null while the bill date's rates load, so nothing shows or saves at another day's rates
  const rates = r?.rates ?? null;
  const product = new Map(setup.products.map((p) => [p.id, p]));
  const groupName = (id: number | null) => setup.groups.find((g) => g.id === id)?.name ?? null;
  const dueDate = due ?? (client ? addDays(billDate, client.creditDays) : billDate);

  const rateOf = (l: Line) => (l.rate !== null ? num(l.rate) : (rates?.[l.itemId] ?? NaN));
  const amount = (l: Line) => {
    const v = num(l.qty) * rateOf(l);
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
  };
  const total = lines.reduce((s, l) => s + amount(l), 0);
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const sig = JSON.stringify([billDate, lines]);
  const warn = shortWarn?.sig === sig ? shortWarn.text : null;

  async function save(allowShort = false) {
    setNote(null);
    setShortWarn(null);
    if (!client) return setNote({ ok: false, text: tr("Choose the customer") });
    if (!lines.length) return setNote({ ok: false, text: tr("Add at least one item") });
    for (const l of lines) {
      const p = product.get(l.itemId)!;
      if (!(num(l.qty) > 0)) return setNote({ ok: false, text: tr("Enter the quantity of {item}", { item: tr(p.name) }) });
      if (!(rateOf(l) >= 0)) return setNote({ ok: false, text: tr("Enter the rate of {item}", { item: tr(p.name) }) });
    }
    if (dueDate < billDate) return setNote({ ok: false, text: tr("The due date can't be before the bill date") });
    setBusy(true);
    try {
      const res = await send<{ id: number }>(
        "/api/bills",
        "POST",
        { clientId: client.id, billDate, dueDate: due, notes: notes.trim() || null, lines: lines.map((l) => ({ itemId: l.itemId, qty: num(l.qty), rate: l.rate === null ? null : num(l.rate) })), ...(allowShort ? { allowShort: true } : {}) },
        `Bill to ${client.name}`,
      );
      onSaved(res.id);
    } catch (x) {
      if (trade && x instanceof ApiRejected && x.code === "shortage") return setShortWarn({ sig, text: tr(x.message) });
      setNote(fail(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={tr("New bill")} sub={client?.name} onClose={onClose} testId="new-bill"
      footer={
        client && (
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-neutral-500">{tr("Total")}</div>
              <div className="text-xl font-semibold tabular-nums" data-testid="bill-total">{rs(total)}</div>
            </div>
            <button type="button" onClick={() => void save()} disabled={busy || !lines.length || !rates} className={`${primaryBtn} px-6`} data-testid="bill-save">{tr("Save bill")}</button>
          </div>
        )
      }>
      <div className="space-y-4 p-4">
        {!client ? (
          <>
            <h3 className="text-sm font-semibold text-neutral-700">{tr("Who is the bill for?")}</h3>
            <CustomerPicker customers={setup.customers} groupName={groupName} onPick={(c) => { setClient(c); setDue(null); setAdding(true); }} />
          </>
        ) : (
          <>
            <div className="flex items-start gap-3 rounded-xl bg-neutral-50 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold" data-testid="bill-customer">{client.name}</div>
                <div className="text-xs text-neutral-600">
                  {groupName(client.groupId) ? tr("{group} prices", { group: groupName(client.groupId)! }) : tr("Standard prices")}
                  {client.balance > 0 && <> · {tr("already owes {amount}", { amount: rs(client.balance) })}</>}
                </div>
              </div>
              <button type="button" onClick={() => { setClient(null); setLines([]); }} className="shrink-0 text-sm font-medium text-brand underline">{tr("Change")}</button>
            </div>

            <section className="space-y-2" aria-label={tr("Items")}>
              {lines.map((l, i) => {
                const p = product.get(l.itemId)!;
                const usual = rates?.[l.itemId];
                const rate = rateOf(l);
                const short = num(l.qty) > p.onHand;
                return (
                  <div key={l.itemId} className="rounded-xl border border-neutral-200 p-3" data-testid={`line-${p.name}`}>
                    <div className="mb-2 flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{tr(p.name)}</div>
                        <div className={`text-xs ${short ? "font-semibold text-red-700" : "text-neutral-500"}`}>
                          {short ? tr("Only {qty} {unit} in stock", { qty: fmtQty(p.onHand), unit: unitLabel(p.unit) }) : tr("{qty} {unit} in stock", { qty: fmtQty(p.onHand), unit: unitLabel(p.unit) })}
                        </div>
                      </div>
                      <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label={tr("Remove {item}", { item: tr(p.name) })} className="-mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-red-700">×</button>
                    </div>
                    <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                      <Field label={tr("Qty ({unit})", { unit: unitLabel(p.unit) })}>
                        <input value={l.qty} onChange={(e) => set(i, { qty: decimal(e.target.value) })} inputMode="decimal" className={`${field} text-right tabular-nums`} name="qty" autoFocus={i === lines.length - 1 && !l.qty} />
                      </Field>
                      <Field label={tr("Rate (₹)")}>
                        <input value={l.rate ?? (usual !== undefined ? String(usual) : "")} onChange={(e) => set(i, { rate: decimal(e.target.value) })} inputMode="decimal" className={`${field} text-right tabular-nums`} name="rate" placeholder={rates ? tr("enter") : ""} />
                      </Field>
                      <div className="min-w-[5.5rem] pb-2 text-right">
                        <div className="text-xs text-neutral-500">{tr("Amount")}</div>
                        <div className="font-semibold tabular-nums">{rs(amount(l))}</div>
                      </div>
                    </div>
                    {Number.isFinite(rate) && (
                      <RateHint rate={rate} usual={usual} list={p.listPrice} groupName={groupName(client.groupId)} onReset={l.rate !== null && usual !== undefined ? () => set(i, { rate: null }) : undefined} />
                    )}
                  </div>
                );
              })}
            </section>

            {adding ? (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-neutral-700">{tr("Add an item")}</h3>
                  {lines.length > 0 && <button type="button" onClick={() => setAdding(false)} className="text-sm text-neutral-500 underline">{tr("Done")}</button>}
                </div>
                <ProductPicker products={setup.products} rates={rates} skip={lines.map((l) => l.itemId)}
                  onPick={(p) => { setLines([...lines, { itemId: p.id, qty: "", rate: null }]); setAdding(false); }} />
              </section>
            ) : (
              <button type="button" onClick={() => setAdding(true)} className={`${secondaryBtn} w-full border-dashed`} data-testid="bill-add-item">+ {tr("Add an item")}</button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <Field label={tr("Bill date")}>
                <input type="date" max={today} value={billDate} onChange={(e) => e.target.value && setBillDate(e.target.value)} className={field} name="billDate" />
              </Field>
              <Field label={tr("Pay by")} hint={due === null ? tr("{n} days credit", { n: client.creditDays }) : undefined}>
                <input type="date" min={billDate} value={dueDate} onChange={(e) => setDue(e.target.value || null)} className={field} name="dueDate" />
              </Field>
            </div>
            <Field label={tr("Note on the bill (optional)")}>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className={field} name="notes" />
            </Field>
            <p className="text-xs text-neutral-500">{tr("Saving takes the goods out of stock and adds {amount} to what {name} owes, to be paid by {date}.", { amount: rs(total), name: client.name, date: formatDay(dueDate, locale) })}</p>
          </>
        )}
        <Notice note={note} />
        {warn && (
          <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="bill-short">
            <p>{warn}</p>
            <p>{can("purchases.receive") ? tr("If you do have it, save anyway: the stock will show below zero until you add what you bought.") : tr("If you do have it, save anyway: the stock will show below zero until the owner adds what was bought.")}</p>
            <button type="button" onClick={() => void save(true)} disabled={busy} className="rounded-md bg-amber-700 px-4 py-1.5 font-semibold text-white disabled:opacity-50" data-testid="bill-save-anyway">
              {tr("Save anyway")}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Why the rate is what it is: the customer's group price, the list price, or a changed rate. */
function RateHint({ rate, usual, list, groupName, onReset }: { rate: number; usual: number | undefined; list: number | null; groupName: string | null; onReset?: () => void }) {
  const { tr } = useI18n();
  if (usual !== undefined && rate !== usual)
    return (
      <p className="mt-1.5 text-xs text-amber-800" data-testid="rate-hint">
        {tr("Changed from their price {price}", { price: rs(usual) })}
        {onReset && <button type="button" onClick={onReset} className="ml-2 font-medium underline">{tr("Use {price}", { price: rs(usual) })}</button>}
      </p>
    );
  if (list !== null && rate !== list)
    return <p className="mt-1.5 text-xs text-sky-800" data-testid="rate-hint">{groupName ? tr("{group} price (list price {price})", { group: groupName, price: rs(list) }) : tr("List price {price}", { price: rs(list) })}</p>;
  return null;
}
