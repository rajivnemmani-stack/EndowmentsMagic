"use client";
import { useState } from "react";
import { useSession } from "@/modules/identity/client";
import { formatDay, send, todayIST, useI18n, useJson } from "@/modules/platform/client";
import type { ResellerSaleDTO } from "../types";
import type { Nav } from "./BillsScreen";
import { field, Field, Loading, Notice, type Note, Pill, primaryBtn, qty, rs, Sheet, type Setup, useFailure } from "./kit";

/** What resellers sold on to their own buyers: who bought, where, what, at what price. */
export function ResellersTab({ nav, setup }: { nav: Nav; setup: Setup | null }) {
  const { tr, locale, unitLabel } = useI18n();
  const { can } = useSession();
  const [resellerId, setResellerId] = useState("");
  const [adding, setAdding] = useState(false);
  const { data, error, reload } = useJson<{ sales: ResellerSaleDTO[] }>(`/api/bills/resellers?r=${nav.rev}${resellerId ? `&resellerId=${resellerId}` : ""}`);
  const resellers = (setup?.customers ?? []).filter((c) => c.isReseller);
  const unitOf = new Map((setup?.products ?? []).map((p) => [p.id, p.unit]));
  const sales = data?.sales ?? [];
  const value = sales.reduce((s, x) => s + (x.amount ?? 0), 0);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 p-3 sm:p-4" data-testid="resellers-tab">
      <p className="text-sm text-neutral-600">{tr("Resellers buy from you and sell on. What they tell you they sold (on WhatsApp or here) shows who buys your goods and where.")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Field label={tr("Reseller")}>
            <select value={resellerId} onChange={(e) => setResellerId(e.target.value)} className={field} name="reseller">
              <option value="">{tr("All resellers")}</option>
              {resellers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
        </div>
        {can("billing.edit") && resellers.length > 0 && <button type="button" onClick={() => setAdding(true)} className={`${primaryBtn} w-full sm:w-auto`} data-testid="reseller-add">+ {tr("Add a sale")}</button>}
      </div>
      {resellers.length === 0 && setup && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{tr("No customer is marked as a reseller yet. Tick \"Reseller\" in a customer's details.")}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="flex justify-between px-1 text-xs text-neutral-500">
            <span>{sales.length === 1 ? tr("1 sale") : tr("{n} sales", { n: sales.length })}</span>
            {value > 0 && <span>{tr("Worth {amount}", { amount: rs(value) })}</span>}
          </div>
          <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200 bg-white" data-testid="reseller-sales">
            {sales.map((s) => (
              <li key={s.id} className="flex items-start gap-3 px-3 py-3 sm:px-4">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{s.buyerName}{s.place && <span className="font-normal text-neutral-500"> · {s.place}</span>}</div>
                  <div className="text-sm text-neutral-700">{qty(s.qty)} {unitLabel(s.itemId ? (unitOf.get(s.itemId) ?? "") : "")} {tr(s.itemName)}{s.rate !== null && <span className="text-neutral-500"> × {rs(s.rate)}</span>}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
                    <span>{formatDay(s.soldOn, locale)}</span>
                    <span>·</span>
                    <span>{tr("sold by {name}", { name: s.resellerName })}</span>
                    {s.source === "whatsapp" && <Pill tone="green">WhatsApp</Pill>}
                  </div>
                </div>
                {s.amount !== null && <span className="shrink-0 font-semibold tabular-nums">{rs(s.amount)}</span>}
              </li>
            ))}
            {sales.length === 0 && <li className="px-4 py-10 text-center text-sm text-neutral-500">{tr("No reseller sales yet.")}</li>}
          </ul>
        </>
      )}
      {adding && setup && <AddSale setup={setup} resellerId={resellerId ? Number(resellerId) : null} onClose={() => setAdding(false)} onSaved={async () => { setAdding(false); await reload(); }} />}
    </div>
  );
}

function AddSale({ setup, resellerId, onClose, onSaved }: { setup: Setup; resellerId: number | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { tr } = useI18n();
  const fail = useFailure();
  const today = todayIST();
  const resellers = setup.customers.filter((c) => c.isReseller && c.active);
  const [f, setF] = useState({ resellerId: String(resellerId ?? resellers[0]?.id ?? ""), soldOn: today, buyerName: "", place: "", itemId: String(setup.products[0]?.id ?? ""), itemText: "", qty: "", rate: "" });
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!(Number(f.qty) > 0)) return setNote({ ok: false, text: tr("Enter the quantity") });
    setBusy(true);
    try {
      await send(
        "/api/bills/resellers",
        "POST",
        {
          resellerId: Number(f.resellerId),
          soldOn: f.soldOn,
          buyerName: f.buyerName.trim(),
          place: f.place.trim() || null,
          itemId: f.itemId ? Number(f.itemId) : null,
          itemText: f.itemId ? null : f.itemText.trim() || null,
          qty: Number(f.qty),
          rate: f.rate ? Number(f.rate) : null,
        },
        "Reseller sale",
      );
      await onSaved();
    } catch (x) {
      setNote(fail(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title={tr("Add a reseller's sale")} onClose={onClose} testId="reseller-form"
      footer={<button type="submit" form="reseller-sale" disabled={busy} className={`${primaryBtn} w-full`} data-testid="reseller-save">{tr("Save")}</button>}>
      <form id="reseller-sale" onSubmit={save} className="space-y-3 p-4">
        <Field label={tr("Reseller")}>
          <select value={f.resellerId} onChange={(e) => setF({ ...f, resellerId: e.target.value })} className={field} name="resellerId">
            {resellers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={tr("Sold to *")}><input required value={f.buyerName} onChange={(e) => setF({ ...f, buyerName: e.target.value })} className={field} name="buyerName" /></Field>
          <Field label={tr("Place")}><input value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} className={field} name="place" /></Field>
        </div>
        <Field label={tr("Item")}>
          <select value={f.itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })} className={field} name="itemId">
            {setup.products.map((p) => <option key={p.id} value={p.id}>{tr(p.name)}</option>)}
            <option value="">{tr("Something else")}</option>
          </select>
        </Field>
        {!f.itemId && <Field label={tr("What was sold? *")}><input required value={f.itemText} onChange={(e) => setF({ ...f, itemText: e.target.value })} className={field} name="itemText" /></Field>}
        <div className="grid grid-cols-3 gap-2">
          <Field label={tr("Qty")}><input value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${field} text-right`} name="qty" /></Field>
          <Field label={tr("Rate (₹)")}><input value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value.replace(/[^\d.]/g, "") })} inputMode="decimal" className={`${field} text-right`} name="rate" /></Field>
          <Field label={tr("Date")}><input type="date" max={today} value={f.soldOn} onChange={(e) => setF({ ...f, soldOn: e.target.value })} className={`${field} px-2`} name="soldOn" /></Field>
        </div>
        <Notice note={note} />
      </form>
    </Sheet>
  );
}
