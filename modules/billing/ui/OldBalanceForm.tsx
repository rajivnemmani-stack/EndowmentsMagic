"use client";
import { useState } from "react";
import { formatDay, send, todayIST, useI18n } from "@/modules/platform/client";
import { field, Field, Notice, type Note, primaryBtn, rs, secondaryBtn, useFailure } from "./kit";

/**
 * What a customer already owed before the app ("old 320"): one amount, no items. It is paid off
 * first, shows in reminders and on the next bill as "old", and is not counted as a sale now.
 */
export function OldBalanceForm({ clientId, name, oldestBill, onDone, onCancel }: { clientId: number; name: string; oldestBill: string | null; onDone: (text: string) => Promise<void>; onCancel: () => void }) {
  const { tr, locale } = useI18n();
  const fail = useFailure();
  const today = todayIST();
  // owed from before their oldest unpaid bill in the app (it was there first), else from today
  const [f, setF] = useState({ amount: "", asOn: oldestBill ?? today, note: "" });
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const amount = Number(f.amount);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!(amount > 0)) return setNote({ ok: false, text: tr("Enter the amount") });
    setBusy(true);
    try {
      await send(`/api/bills/customers/${clientId}/old-balance`, "POST", { amount, asOn: f.asOn, note: f.note.trim() || null }, `Old balance ${amount} for ${name}`);
      await onDone(tr("Old balance of {amount} added for {name} (owed since {date}).", { amount: rs(amount), name, date: formatDay(f.asOn, locale) }));
    } catch (x) {
      setNote(fail(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3" data-testid="old-balance-form">
      <p className="text-sm text-neutral-700">{tr("What {name} already owed before you started using the app. It is paid off first, and it is not counted as a sale again.", { name })}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr("Amount (₹)")}>
          <input required autoFocus inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^0-9.]/g, "") })} className={`${field} tabular-nums`} name="amount" placeholder="320" />
        </Field>
        <Field label={tr("Owed since")}>
          <input type="date" required max={today} value={f.asOn} onChange={(e) => setF({ ...f, asOn: e.target.value })} className={field} name="asOn" />
        </Field>
      </div>
      <Field label={tr("Note (optional)")}>
        <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={field} name="note" placeholder={tr("e.g. last order")} maxLength={200} />
      </Field>
      <Notice note={note} />
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !(amount > 0)} className={`${primaryBtn} flex-1`} data-testid="old-balance-save">{amount > 0 ? tr("Add old balance {amount}", { amount: rs(amount) }) : tr("Add old balance")}</button>
        <button type="button" onClick={onCancel} className={secondaryBtn}>{tr("Cancel")}</button>
      </div>
    </form>
  );
}
