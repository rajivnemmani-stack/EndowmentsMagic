"use client";
import { useState } from "react";
import { useSession } from "@/modules/identity/client";
import { errorText, formatRupees, send, useI18n, type ReminderSettings } from "@/modules/platform/client";
import type { MessagesBundle } from "../types";
import { prettyPhone } from "./MessagesScreen";

const HOURS = Array.from({ length: 25 }, (_, h) => h);
const hourLabel = (h: number, locale: string, tr: (s: string) => string) =>
  h === 24 ? tr("Midnight") : new Date(2026, 0, 1, h).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });

/** Automatic WhatsApp reminders for unpaid customer bills: the settings, who is due today, and "send now". */
export function RemindersTab({ data, reload }: { data: MessagesBundle; reload: () => Promise<void> }) {
  const { tr } = useI18n();
  if (!data.reminders)
    return (
      <div className="p-4 sm:p-6">
        <p className="max-w-xl rounded-lg border border-neutral-200 bg-white p-4 text-sm text-neutral-600">{tr("Reminders are about unpaid customer bills. This business does not use customer bills, so there is nothing to remind.")}</p>
      </div>
    );
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto grid max-w-5xl gap-4 p-3 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <SettingsCard settings={data.reminders.settings} whatsappLive={data.channels.whatsapp} reload={reload} />
        <DueToday planned={data.reminders.planned} reload={reload} />
      </div>
    </div>
  );
}

function SettingsCard({ settings, whatsappLive, reload }: { settings: ReminderSettings; whatsappLive: boolean; reload: () => Promise<void> }) {
  const { tr, locale } = useI18n();
  const { can, me } = useSession();
  const edit = can("messages.manage") && !me?.tenant.suspended;
  const [f, setF] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const changed = JSON.stringify(f) !== JSON.stringify(settings);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await send("/api/messages/reminders", "PUT", f, "Save reminder settings");
      await reload();
      setNote({ ok: true, text: tr("Saved.") });
    } catch (x) {
      setNote({ ok: false, text: tr(errorText(x)) });
    } finally {
      setBusy(false);
    }
  }

  const select = "rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm disabled:bg-neutral-50";
  return (
    <form onSubmit={save} className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5" data-testid="reminder-settings">
      <h2 className="text-base font-semibold">{tr("Automatic payment reminders")}</h2>
      <p className="mt-1 text-sm text-neutral-600">{tr("When a bill is due, the customer gets a WhatsApp message listing all their unpaid bills and the total.")}</p>

      <label className="relative mt-4 flex items-center justify-between gap-4 rounded-lg bg-neutral-50 px-3 py-3">
        <span>
          <span className="block text-sm font-medium">{tr("Send reminders on WhatsApp")}</span>
          <span className="block text-xs text-neutral-500">{f.enabled ? tr("On: customers with an unpaid bill get reminders from its due date.") : tr("Off: nobody gets reminders.")}</span>
        </span>
        <input type="checkbox" role="switch" checked={f.enabled} disabled={!edit} onChange={(e) => setF({ ...f, enabled: e.target.checked })} data-testid="rem-enabled"
          className="peer sr-only" />
        <span aria-hidden className={`relative h-6 w-11 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-orange-300 ${f.enabled ? "bg-brand" : "bg-neutral-300"}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${f.enabled ? "left-[1.375rem]" : "left-0.5"}`} />
        </span>
      </label>

      <fieldset disabled={!edit || !f.enabled} className="mt-4 space-y-4 disabled:opacity-60">
        <div className="text-sm">
          <span className="mb-1 block font-medium">{tr("How often")}</span>
          <span className="flex flex-wrap items-center gap-2">
            {tr("Remind again every")}
            <input type="number" min={1} max={60} value={f.everyDays} onChange={(e) => setF({ ...f, everyDays: Math.max(1, Number(e.target.value) || 1) })}
              className={`${select} w-16 text-right tabular-nums`} aria-label={tr("Days between reminders")} data-testid="rem-every" />
            {tr(f.everyDays === 1 ? "day while a bill stays unpaid" : "days while a bill stays unpaid")}
          </span>
        </div>
        <div className="text-sm">
          <span className="mb-1 block font-medium">{tr("At what time")}</span>
          <span className="flex flex-wrap items-center gap-2">
            {tr("Only between")}
            <select value={f.fromHour} onChange={(e) => setF({ ...f, fromHour: Number(e.target.value) })} className={select} aria-label={tr("From")} data-testid="rem-from">
              {HOURS.slice(0, 24).map((h) => <option key={h} value={h}>{hourLabel(h, locale, tr)}</option>)}
            </select>
            {tr("and")}
            <select value={f.toHour} onChange={(e) => setF({ ...f, toHour: Number(e.target.value) })} className={select} aria-label={tr("Until")} data-testid="rem-to">
              {HOURS.slice(1).map((h) => <option key={h} value={h}>{hourLabel(h, locale, tr)}</option>)}
            </select>
            <span className="text-neutral-500">{tr("(India time)")}</span>
          </span>
          {f.fromHour >= f.toHour && <span role="alert" className="mt-1 block text-xs text-red-700">{tr("The 'from' hour must be before the 'until' hour")}</span>}
        </div>
        <div className="text-sm">
          <span className="mb-1 block font-medium">{tr("When to stop")}</span>
          <label className="flex items-center gap-2">
            <input type="radio" className="accent-brand" name="max" checked={f.maxCount === null} onChange={() => setF({ ...f, maxCount: null })} data-testid="rem-nolimit" />
            {tr("Keep reminding until the bill is paid")}
          </label>
          <label className="mt-1.5 flex flex-wrap items-center gap-2">
            <input type="radio" className="accent-brand" name="max" checked={f.maxCount !== null} onChange={() => setF({ ...f, maxCount: f.maxCount ?? 5 })} />
            {tr("Stop after")}
            <input type="number" min={1} max={100} value={f.maxCount ?? 5} disabled={f.maxCount === null || !edit || !f.enabled}
              onChange={(e) => setF({ ...f, maxCount: Math.max(1, Number(e.target.value) || 1) })} className={`${select} w-16 text-right tabular-nums`} aria-label={tr("Most reminders for one bill")} data-testid="rem-max" />
            {tr("reminders for one bill")}
          </label>
        </div>
      </fieldset>

      <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-neutral-600">
        <li>{tr("Without a promised day, the first reminder goes out on the due date, then every few days as set above.")}</li>
        <li>{tr("When the customer (\"Ok anna tuesday\") or you (\"Ramesh will pay tuesday\") give a day, the first reminder asks for the money on that day, then every few days after.")}</li>
        <li>{tr("At most one message a day per customer.")}</li>
        {!whatsappLive && <li className="font-medium text-amber-900">{tr("WhatsApp is not set up yet: reminders are recorded on this screen, not sent.")}</li>}
      </ul>

      {note && <p role={note.ok ? "status" : "alert"} className={`mt-3 rounded px-3 py-2 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{note.text}</p>}
      {edit && (
        <div className="mt-4 flex justify-end">
          <button type="submit" disabled={busy || !changed || f.fromHour >= f.toHour} data-testid="rem-save" className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
            {busy ? tr("Saving…") : tr("Save")}
          </button>
        </div>
      )}
    </form>
  );
}

function DueToday({ planned, reload }: { planned: NonNullable<MessagesBundle["reminders"]>["planned"]; reload: () => Promise<void> }) {
  const { tr } = useI18n();
  const { can, me } = useSession();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function runNow() {
    setBusy(true);
    setNote(null);
    try {
      const r = await send<{ reminders: { queued: number } }>("/api/messages/run", "POST", {}, "Send due reminders now");
      await reload();
      setNote({
        ok: true,
        text: r.reminders.queued
          ? tr(r.reminders.queued === 1 ? "1 reminder sent. See it under Conversations." : "{n} reminders sent. See them under Conversations.", { n: r.reminders.queued })
          : tr("No reminder went out: they are off, it is outside the hours, or everyone due was already reminded today."),
      });
    } catch (x) {
      setNote({ ok: false, text: tr(errorText(x)) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="self-start rounded-xl border border-neutral-200 bg-white p-4 sm:p-5" data-testid="reminders-due">
      <h2 className="text-base font-semibold">{tr("Due for a reminder now")}</h2>
      <p className="mt-1 text-sm text-neutral-600">{tr("Customers who would get a reminder the next time they go out.")}</p>
      {planned.length ? (
        <ul className="mt-3 divide-y divide-neutral-100 rounded-lg border border-neutral-200">
          {planned.map((p) => (
            <li key={p.phone} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.name}</span>
                <span className="block text-xs text-neutral-500">{prettyPhone(p.phone)} · {tr(p.bills === 1 ? "1 bill" : "{n} bills", { n: p.bills })}</span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{formatRupees(p.total)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 rounded-lg bg-neutral-50 px-3 py-4 text-center text-sm text-neutral-500">{tr("Nobody is due for a reminder.")}</p>
      )}
      {can("messages.manage") && !me?.tenant.suspended && (
        <button type="button" onClick={() => void runNow()} disabled={busy} data-testid="run-reminders"
          className="mt-4 w-full rounded-lg border border-brand px-4 py-2 text-sm font-semibold text-brand hover:bg-orange-50 disabled:opacity-40">
          {busy ? tr("Sending…") : tr("Send due reminders now")}
        </button>
      )}
      {note && <p role={note.ok ? "status" : "alert"} className={`mt-3 rounded px-3 py-2 text-sm ${note.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{note.text}</p>}
    </section>
  );
}
