"use client";
import { useState } from "react";
import { useSession } from "@/modules/identity/client";
import { errorText, formatDayShort, formatRupees, QueuedOffline, send, todayIST, useI18n, useJson } from "@/modules/platform/client";
import { SPEND_CATEGORIES } from "../spend-kinds";
import type { SpendDTO, SpendEntryDTO } from "../types";

/** whole rupees without ".00" */
const rs = (n: number) => formatRupees(n).replace(/\.00$/, "");
const VENDOR = "vendor";

/**
 * Money spent: bottles, transport, rent… (they come off the profit) and paying vendors for what was
 * bought on credit. Paid in cash or online; one tap to undo a mistake.
 */
export function SpendScreen() {
  const { tr, locale } = useI18n();
  const { can } = useSession();
  const today = todayIST();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [rev, setRev] = useState(0);
  const { data, error } = useJson<SpendDTO>(`/api/spend?month=${month}&r=${rev}`);
  const [form, setForm] = useState<{ vendorId?: number; amount?: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const done = (text: string) => {
    setForm(null);
    setToast(text);
    setRev((r) => r + 1);
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-3 sm:p-4" data-testid="spend">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {can("accounts.post") && (
          <button type="button" onClick={() => { setToast(null); setForm(form ? null : {}); }} data-testid="spend-new"
            className="rounded-lg bg-brand px-5 py-3 text-base font-semibold text-white">
            <span aria-hidden className="text-lg leading-none">−</span> {tr("Money spent")}
          </button>
        )}
        <label className="flex items-center gap-2 text-sm text-neutral-600">
          {tr("Month")}
          <input type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm" data-testid="spend-month" />
        </label>
      </div>

      {toast && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800" data-testid="spend-toast">{toast}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
      {form && data && <SpendForm owed={data.owed} preset={form} onCancel={() => setForm(null)} onSaved={done} />}

      {!data ? (
        <div className="h-40 animate-pulse rounded-xl bg-neutral-100" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            <Tile label={tr("Running costs")} value={rs(data.runningCosts)} note={tr("bottles, transport, rent… (come off your profit)")} testid="spend-running" />
            <Tile label={tr("Paid to vendors")} value={rs(data.paidToVendors)} note={tr("for stock you bought")} testid="spend-vendors-paid" />
          </div>

          {data.owed.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-amber-50/50" data-testid="spend-owed">
              <h2 className="border-b border-amber-100 px-4 py-2.5 text-sm font-semibold">{tr("You still owe")}</h2>
              <ul className="divide-y divide-amber-100">
                {data.owed.map((o) => (
                  <li key={o.supplierId} className="flex items-center gap-3 px-4 py-2.5" data-testid={`owed-${o.name}`}>
                    <span className="min-w-0 flex-1 truncate font-medium">{o.name}</span>
                    <span className="font-semibold tabular-nums">{rs(o.owed)}</span>
                    {can("accounts.post") && (
                      <button type="button" onClick={() => { setToast(null); setForm({ vendorId: o.supplierId, amount: o.owed }); }} data-testid={`pay-${o.name}`}
                        className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-neutral-50">
                        {tr("Pay")}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-xl border border-neutral-200 bg-white">
            <h2 className="border-b border-neutral-100 px-4 py-2.5 text-sm font-semibold">
              {tr("Spent in {month}", { month: new Date(`${month}-01T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" }) })}
            </h2>
            {data.entries.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-neutral-500">{tr("Nothing spent this month.")}</p>
            ) : (
              <ul className="divide-y divide-neutral-100" data-testid="spend-list">
                {data.entries.map((e) => <Entry key={e.id} e={e} onUndone={() => done(tr("Undone: {no} no longer counts.", { no: e.voucherNo }))} />)}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, note, testid }: { label: string; value: string; note: string; testid: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3" data-testid={testid}>
      <div className="text-sm text-neutral-600">{label}</div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-neutral-500">{note}</div>
    </div>
  );
}

function Entry({ e, onUndone }: { e: SpendEntryDTO; onUndone: () => void }) {
  const { tr, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const label = e.vendor ? tr("Paid {name}", { name: e.vendor }) : tr(SPEND_CATEGORIES.find((c) => c.code === e.category)?.label ?? "Other expenses");
  // the note is shown when it says more than the label (it defaults to it)
  const note = e.note && e.note !== label && e.note !== SPEND_CATEGORIES.find((c) => c.code === e.category)?.label && e.note !== "Paid to vendor" && !e.fromStock ? e.note : null;
  async function undo() {
    if (!window.confirm(tr("Undo {label}, {amount}? It will no longer count.", { label, amount: rs(e.amount) }))) return;
    setBusy(true);
    setErr(null);
    try {
      await send(`/api/accounts/vouchers/${e.id}/reverse`, "POST", { reason: "Entered by mistake" }, `Undo ${e.voucherNo}`);
      onUndone();
    } catch (x) {
      setErr(x instanceof QueuedOffline ? tr("No internet: it will be undone when the connection is back.") : tr(errorText(x)));
      setBusy(false);
    }
  }
  return (
    <li className={`flex items-start gap-3 px-4 py-2.5 ${e.cancelled ? "opacity-50" : ""}`} data-testid={`spend-row-${e.voucherNo}`}>
      <span className="min-w-0 flex-1">
        <span className={`block truncate font-medium ${e.cancelled ? "line-through" : ""}`}>{label}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
          <span>{formatDayShort(e.date, locale)}</span>
          <span>{e.paidBy === "cash" ? tr("Cash") : tr("Online")}</span>
          {e.fromStock && <span>{tr("when the stock was bought")}</span>}
          {note && <span className="truncate">{note}</span>}
          {e.cancelled && <span className="font-semibold text-neutral-600">{tr("Undone")}</span>}
        </span>
        {err && <span role="alert" className="block text-xs text-red-700">{err}</span>}
      </span>
      <span className="font-semibold tabular-nums">{rs(e.amount)}</span>
      {e.canUndo && (
        <button type="button" onClick={() => void undo()} disabled={busy} data-testid="spend-undo"
          className="rounded-md px-2 py-1 text-xs font-semibold text-neutral-600 hover:bg-neutral-100 disabled:opacity-40">
          {tr("Undo")}
        </button>
      )}
    </li>
  );
}

function SpendForm({ owed, preset, onCancel, onSaved }: { owed: SpendDTO["owed"]; preset: { vendorId?: number; amount?: number }; onCancel: () => void; onSaved: (text: string) => void }) {
  const { tr } = useI18n();
  const today = todayIST();
  const [what, setWhat] = useState<string>(preset.vendorId ? VENDOR : "");
  const [vendorId, setVendorId] = useState<number>(preset.vendorId ?? 0);
  const [amount, setAmount] = useState(preset.amount ? String(preset.amount) : "");
  const [paidBy, setPaidBy] = useState<"cash" | "online">("cash");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const chip = (on: boolean) => `rounded-lg border px-3 py-2 text-left text-sm ${on ? "border-brand bg-orange-50 font-semibold text-orange-900" : "border-neutral-300 bg-white hover:bg-neutral-50"}`;
  const field = "w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base";

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    setErr(null);
    if (!what) return setErr(tr("Pick what the money was for"));
    if (what === VENDOR && !vendorId) return setErr(tr("Pick the vendor"));
    const n = Number(amount);
    if (!(n > 0)) return setErr(tr("Enter an amount"));
    setBusy(true);
    try {
      await send("/api/spend", "POST", { date, vendorId: what === VENDOR ? vendorId : null, category: what === VENDOR ? null : what, amount: n, paidBy, note: note.trim() || null }, "Money spent");
      onSaved(tr("Saved: {amount} spent.", { amount: rs(n) }));
    } catch (x) {
      if (x instanceof QueuedOffline) onSaved(tr("No internet: saved on this phone, it will be recorded when the connection is back."));
      else setErr(tr(errorText(x)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4" data-testid="spend-form">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{tr("What was it for?")}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SPEND_CATEGORIES.map((c) => (
            <button key={c.code} type="button" aria-pressed={what === c.code} onClick={() => setWhat(c.code)} className={chip(what === c.code)} data-testid={`spend-cat-${c.code}`}>
              {tr(c.label)}
            </button>
          ))}
          <button type="button" aria-pressed={what === VENDOR} onClick={() => setWhat(VENDOR)} className={chip(what === VENDOR)} data-testid="spend-cat-vendor">
            {tr("Paid a vendor")}
          </button>
        </div>
      </fieldset>

      {what === VENDOR &&
        (owed.length === 0 ? (
          <p className="rounded-lg bg-neutral-50 px-3 py-2 text-sm text-neutral-600">{tr("You don't owe any vendor. Stock paid for when it was bought is already settled.")}</p>
        ) : (
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Vendor")}</span>
            <select value={vendorId || ""} onChange={(e) => { const id = Number(e.target.value); setVendorId(id); const o = owed.find((x) => x.supplierId === id); if (o) setAmount(String(o.owed)); }} className={field} data-testid="spend-vendor">
              <option value="">{tr("Choose…")}</option>
              {owed.map((o) => <option key={o.supplierId} value={o.supplierId}>{tr("{name} (you owe {amount})", { name: o.name, amount: rs(o.owed) })}</option>)}
            </select>
          </label>
        ))}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Amount (₹)")}</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" className={`${field} tabular-nums`} data-testid="spend-amount" />
        </label>
        <div className="text-sm">
          <span className="mb-1 block font-medium">{tr("Paid by")}</span>
          <div className="inline-flex w-full rounded-lg border border-neutral-300 bg-white p-0.5" role="group">
            {(["cash", "online"] as const).map((p) => (
              <button key={p} type="button" aria-pressed={paidBy === p} onClick={() => setPaidBy(p)} data-testid={`spend-paid-${p}`}
                className={`flex-1 rounded-md px-3 py-1.5 ${paidBy === p ? "bg-neutral-900 font-semibold text-white" : "text-neutral-700"}`}>
                {p === "cash" ? tr("Cash") : tr("Online")}
              </button>
            ))}
          </div>
        </div>
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Date")}</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={field} />
        </label>
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Note")} <span className="font-normal text-neutral-500">{tr("optional")}</span></span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={tr("e.g. 200 bottles")} className={field} data-testid="spend-note" />
        </label>
      </div>

      {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="rounded-lg bg-brand px-5 py-2.5 font-semibold text-white disabled:opacity-40" data-testid="spend-save">{tr("Save")}</button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-neutral-300 px-4 py-2.5 font-semibold text-neutral-700">{tr("Cancel")}</button>
      </div>
    </form>
  );
}
