"use client";
import { useState } from "react";
import { formatDay, formatDayShort, send, todayIST, useI18n } from "@/modules/platform/client";
import type { CustomerStatementDTO } from "../types";
import { field, Field, Notice, type Note, primaryBtn, rs, secondaryBtn, useFailure } from "./kit";

type Open = CustomerStatementDTO["open"][number];

/**
 * The day a customer promised to pay: for all their unpaid bills, for the bills ticked, or (from a
 * bill) for that bill only. That day they are asked for the money, then every few days.
 */
export function PromiseForm({ clientId, open, only, current, onDone }: { clientId: number; open: Open[]; only?: number; current: string | null; onDone: (text: string) => Promise<void> }) {
  const { tr, locale } = useI18n();
  const fail = useFailure();
  const today = todayIST();
  const [date, setDate] = useState(current && current >= today ? current : today);
  const [choose, setChoose] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const dueIds = only !== undefined ? [only] : choose ? picked : null;

  async function save(promisedOn: string | null) {
    if (dueIds?.length === 0) return setNote({ ok: false, text: tr("Tick the bills the promise is for") });
    setBusy(true);
    try {
      const r = await send<{ bills: number; owed: number }>(`/api/bills/customers/${clientId}/promise`, "PUT", { promisedOn, dueIds }, promisedOn ? "Promise date" : "Clear promise");
      await onDone(
        promisedOn
          ? tr("Promise saved: {amount} on {date}. They will be asked for it that day.", { amount: rs(r?.owed ?? 0), date: formatDay(promisedOn, locale) })
          : tr("Promise cleared."),
      );
    } catch (x) {
      setNote(fail(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-3" data-testid="promise-form">
      <Field label={tr("They promised to pay on")} hint={tr("That day they get a WhatsApp message asking for the money, then one every few days.")}>
        <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className={field} name="promisedOn" />
      </Field>
      {only === undefined && open.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-neutral-700">{tr("For which bills?")}</legend>
          <div className="inline-flex rounded-lg border border-neutral-300 bg-white p-0.5 text-sm" role="group">
            <button type="button" aria-pressed={!choose} onClick={() => setChoose(false)} className={`rounded-md px-3 py-1.5 ${!choose ? "bg-neutral-900 font-semibold text-white" : "text-neutral-700"}`}>{tr("All unpaid bills")}</button>
            <button type="button" aria-pressed={choose} onClick={() => setChoose(true)} className={`rounded-md px-3 py-1.5 ${choose ? "bg-neutral-900 font-semibold text-white" : "text-neutral-700"}`} data-testid="promise-choose">{tr("I'll choose")}</button>
          </div>
          {choose && (
            <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200 bg-white">
              {open.map((o) => (
                <li key={o.dueId}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                    <input type="checkbox" className="h-5 w-5 shrink-0" checked={picked.includes(o.dueId)} onChange={(e) => setPicked(e.target.checked ? [...picked, o.dueId] : picked.filter((x) => x !== o.dueId))} aria-label={o.old ? tr("Old balance") : o.billNo} />
                    <span className="min-w-0 flex-1 text-sm">{o.old ? tr("Old balance") : o.billNo} · {formatDayShort(o.billDate, locale)}</span>
                    <span className="shrink-0 text-sm tabular-nums">{rs(o.balance)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !date} onClick={() => void save(date)} className={`${primaryBtn} flex-1`} data-testid="promise-save">{tr("Save promise")}</button>
        {current && <button type="button" disabled={busy} onClick={() => void save(null)} className={secondaryBtn} data-testid="promise-clear">{tr("Clear promise")}</button>}
      </div>
      <Notice note={note} />
    </div>
  );
}
