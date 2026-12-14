"use client";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/modules/identity/client";
import { ClientForm, type ClientGroupDTO } from "@/modules/parties/client";
import { formatDay, formatDayShort, msg, send, todayIST, useI18n, useJson, whatsappText } from "@/modules/platform/client";
import { reminderMessage } from "../text";
import type { CustomerStatementDTO } from "../types";
import type { Nav } from "./BillsScreen";
import { billLateness, type CreditScore, type Lateness } from "@/modules/payments/client";
import { box, field, Field, GradeBadge, gradeLine, gradeRank, LATENESS, Loading, matches, moneyBtn, Notice, type Note, Pill, primaryBtn, rs, SearchBox, secondaryBtn, Sheet, type Setup, useFailure } from "./kit";
import { OldBalanceForm } from "./OldBalanceForm";
import { PromiseForm } from "./PromiseForm";
import { ReceiveMoney } from "./ReceiveMoney";

type Filter = "all" | "owe" | "late" | "resellers";
type Sort = "name" | "owes" | "grade";
const FILTERS: [Filter, string][] = [["all", msg("All")], ["owe", msg("Owe money")], ["late", msg("Late")], ["resellers", msg("Resellers")]];

/** Customers with what each owes; add one, or manage price groups. */
export function CustomersTab({ nav, setup }: { nav: Nav; setup: Setup | null }) {
  const { tr, locale } = useI18n();
  const { can } = useSession();
  const sp = useSearchParams();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>(FILTERS.find(([f]) => f === sp.get("filter"))?.[0] ?? "all");
  const [sort, setSort] = useState<Sort>(filter === "all" ? "name" : "owes");
  if (!setup) return <Loading />;
  const groupName = (id: number | null) => setup.groups.find((g) => g.id === id)?.name ?? null;
  const shown = setup.customers
    .filter((c) => (filter === "all" ? c.active : filter === "owe" ? c.balance > 0 : filter === "late" ? c.overdue > 0 : c.isReseller))
    .filter((c) => matches(q, c.name, c.contactPerson, c.phone))
    .sort((a, b) =>
      sort === "grade" ? gradeRank(a.credit.grade) - gradeRank(b.credit.grade) || b.balance - a.balance : sort === "owes" ? b.balance - a.balance || a.name.localeCompare(b.name) : a.name.localeCompare(b.name),
    );
  const total = shown.reduce((s, c) => s + c.balance, 0);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-3 p-3 sm:p-4" data-testid="customers-tab">
      <div className="flex flex-wrap gap-2">
        <div className="min-w-0 flex-1 basis-56"><SearchBox value={q} onChange={setQ} placeholder={tr("Search customer name or mobile")} /></div>
        <div className="flex w-full gap-2 sm:w-auto">
          {can("payments.edit") && <button type="button" onClick={() => nav.go({ new: "customer" })} className={`${primaryBtn} flex-1 sm:flex-none`} data-testid="customer-new">+ {tr("New customer")}</button>}
          <button type="button" onClick={() => nav.go({ groups: 1 })} className={`${secondaryBtn} flex-1 sm:flex-none`} data-testid="groups-open">{tr("Groups & prices")}</button>
        </div>
      </div>
      <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-1 text-sm sm:mx-0 sm:px-0" role="group" aria-label={tr("Show")}>
        {FILTERS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={`shrink-0 rounded-full px-3 py-1.5 ${filter === k ? "bg-neutral-900 text-white" : "bg-white text-neutral-700 ring-1 ring-neutral-200 hover:bg-neutral-100"}`}>
            {tr(label)}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 px-1 text-xs text-neutral-500">
        <span>
          {shown.length === 1 ? tr("1 customer") : tr("{n} customers", { n: shown.length })}
          {total > 0 && <> · {tr("They owe {amount}", { amount: rs(total) })}</>}
        </span>
        <label className="flex shrink-0 items-center gap-1.5">
          {tr("Sort")}
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-md border border-neutral-300 bg-white px-1.5 py-1 text-xs text-neutral-800" data-testid="customers-sort">
            <option value="name">{tr("Name")}</option>
            <option value="owes">{tr("Owes most")}</option>
            <option value="grade">{tr("Grade (best first)")}</option>
          </select>
        </label>
      </div>
      <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200 bg-white" data-testid="customers-list">
        {shown.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => nav.go({ customer: c.id })} className={`flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-neutral-50 sm:px-4 ${c.active ? "" : "opacity-60"}`} data-testid={`customer-row-${c.name}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-neutral-500">
                  <GradeBadge credit={c.credit} />
                  <span className="truncate">{groupName(c.groupId) ?? tr("Standard prices")}</span>
                  {c.isReseller && <Pill tone="amber">{tr("Reseller")}</Pill>}
                  {c.whatsappOptIn && <Pill tone="green">WhatsApp</Pill>}
                  {c.remindersOff && <Pill tone="grey">{tr("No reminders")}</Pill>}
                  {!c.active && <Pill tone="grey">{tr("Inactive")}</Pill>}
                </span>
              </span>
              <span className="shrink-0 text-right">
                {c.balance > 0 ? (
                  <span className="block font-semibold tabular-nums">{rs(c.balance)}</span>
                ) : c.advance > 0 ? (
                  <span className="block text-sm font-medium text-sky-800" data-testid="customer-row-advance">{tr("{amount} paid ahead", { amount: rs(c.advance) })}</span>
                ) : (
                  <span className="block text-sm text-neutral-400">{tr("nothing due")}</span>
                )}
                {c.overdue > 0 && <LateText now={c.credit.now} amount={c.overdue} />}
                {c.promisedOn && c.balance > 0 && <span className="block text-xs text-sky-800">{tr("promised {date}", { date: formatDayShort(c.promisedOn, locale) })}</span>}
              </span>
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-4 py-10 text-center text-sm text-neutral-500">{tr("No customers here.")}</li>}
      </ul>
    </div>
  );
}

export function NewCustomerSheet({ setup, onClose, onSaved }: { setup: Setup; onClose: () => void; onSaved: (id: number | null) => void }) {
  const { tr } = useI18n();
  return (
    <Sheet title={tr("New customer")} onClose={onClose} testId="customer-form-sheet">
      <ClientForm readOnly={false} groups={setup.groups} title={false} onClose={onClose} onSaved={async (c) => onSaved(c?.id ?? null)} />
    </Sheet>
  );
}

/** A customer's account: what they owe bill by bill, money received, promise, reminders, details. */
export function CustomerSheet({ id, setup, nav, onClose }: { id: number; setup: Setup; nav: Nav; onClose: () => void }) {
  const { tr, locale } = useI18n();
  const { can } = useSession();
  const { data, error, reload } = useJson<{ statement: CustomerStatementDTO }>(`/api/bills/customers/${id}?r=${nav.rev}`);
  const [mode, setMode] = useState<"money" | "promise" | "edit" | "old" | null>(null);
  const [note, setNote] = useState<Note>(null);
  const row = setup.customers.find((c) => c.id === id);
  const st = data?.statement;
  const title = row?.name ?? st?.client.name ?? tr("Customer");
  // the statement names bills by number: find the bill's id to open it
  const openBill = async (billNo: string) => {
    const r = await fetch(`/api/bills?clientId=${id}`, { cache: "no-store" });
    const b = r.ok ? ((await r.json()) as { bills: { id: number; docNo: string }[] }).bills.find((x) => x.docNo === billNo) : undefined;
    if (b) nav.go({ bill: b.id });
  };

  if (mode === "money") return <ReceiveMoney setup={setup} customerId={id} onClose={() => setMode(null)} onSaved={() => { void reload(); nav.refresh(); }} />;
  if (mode === "edit" && row)
    return (
      <Sheet title={tr("Change details")} sub={row.name} onClose={() => setMode(null)} testId="customer-form-sheet">
        <ClientForm client={row} readOnly={!can("payments.edit")} groups={setup.groups} title={false} onClose={() => setMode(null)} onSaved={async () => { setMode(null); nav.refresh(); }} />
      </Sheet>
    );

  const promised = st?.open.map((o) => o.promisedOn).filter((d): d is string => !!d).sort()[0] ?? null;
  const groupName = setup.groups.find((g) => g.id === row?.groupId)?.name ?? null;
  return (
    <Sheet title={title} sub={[row?.phone, groupName ?? tr("Standard prices")].filter(Boolean).join(" · ")} onClose={onClose} testId="customer-sheet">
      {!st ? (
        error ? <p role="alert" className="m-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p> : <Loading />
      ) : (
        <div className="space-y-4 p-4">
          <div className="rounded-xl bg-neutral-50 px-4 py-3">
            {st.advance > 0 ? (
              <>
                <div className="text-sm text-neutral-600">{tr("Paid ahead (for their next bill)")}</div>
                <div className="text-3xl font-semibold tabular-nums text-sky-800" data-testid="customer-advance">{rs(st.advance)}</div>
              </>
            ) : (
              <>
                <div className="text-sm text-neutral-600">{tr("Owes you")}</div>
                <div className="text-3xl font-semibold tabular-nums" data-testid="customer-balance">{rs(st.balance)}</div>
              </>
            )}
            <div className="mt-1 flex flex-wrap gap-1.5">
              {row && row.overdue > 0 && <LatePill now={row.credit.now} amount={row.overdue} />}
              {promised && <Pill tone="blue">{tr("promised {date}", { date: formatDay(promised, locale) })}</Pill>}
              {row?.isReseller && <Pill tone="amber">{tr("Reseller")}</Pill>}
              {row?.remindersOff && <Pill tone="grey">{tr("No reminders")}</Pill>}
            </div>
            <div className="mt-2 text-xs text-neutral-500">{tr("Billed {billed}, received {received} in all", { billed: rs(st.billed), received: rs(st.received) })}</div>
          </div>
          {row && <CreditCard credit={row.credit} />}

          <div className="grid grid-cols-2 gap-2 text-sm sm:text-base">
            {can("payments.edit") && <button type="button" onClick={() => setMode("money")} className={moneyBtn} data-testid="customer-money">{tr("Money received")}</button>}
            {can("billing.edit") && <button type="button" onClick={() => nav.go({ new: "bill" })} className={primaryBtn} data-testid="customer-bill">+ {tr("New bill")}</button>}
            {can("payments.edit") && st.balance > 0 && <button type="button" onClick={() => { setNote(null); setMode(mode === "promise" ? null : "promise"); }} className={secondaryBtn} data-testid="customer-promise">{tr("Promise date")}</button>}
            {st.balance > 0 && (
              <button type="button" onClick={() => whatsappText(reminderMessage(st.client.name, st.open), st.client.phone ?? undefined)} className={secondaryBtn}>{tr("WhatsApp reminder")}</button>
            )}
            <button type="button" onClick={() => setMode("edit")} className={secondaryBtn} data-testid="customer-edit">{tr("Change details")}</button>
            {can("accounts.post") && <button type="button" onClick={() => { setNote(null); setMode(mode === "old" ? null : "old"); }} className={secondaryBtn} data-testid="customer-old">+ {tr("Old balance")}</button>}
          </div>

          {mode === "old" && <OldBalanceForm clientId={id} name={st.client.name} oldestBill={st.open.filter((o) => !o.old).map((o) => o.billDate).sort()[0] ?? null} onCancel={() => setMode(null)} onDone={async (text) => { setMode(null); setNote({ ok: true, text }); await reload(); nav.refresh(); }} />}
          {mode === "promise" && <PromiseForm clientId={id} open={st.open} current={promised} onDone={async (text) => { setMode(null); setNote({ ok: true, text }); await reload(); nav.refresh(); }} />}
          <Notice note={note} />

          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-neutral-700">{tr("Bills not paid (oldest first)")}</h3>
            {st.open.length === 0 ? (
              <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-500">{tr("All bills are paid.")}</p>
            ) : (
              <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200" data-testid="customer-open">
                {st.open.map((o) => (
                  <li key={o.dueId}>
                    {o.old ? (
                      <OldBalanceRow o={o} canUndo={can("accounts.post")} onUndone={async (text) => { setNote({ ok: true, text }); await reload(); nav.refresh(); }} onFail={setNote} />
                    ) : (
                      <OpenBillRow o={o} onOpen={(billNo) => void openBill(billNo)} />
                    )}
                  </li>
                ))}
              </ul>
            )}
            {st.oldPaidAhead.length > 0 && (
              <ul className="mt-2 divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200" data-testid="customer-old-paid-ahead">
                {st.oldPaidAhead.map((o) => (
                  <li key={o.dueId}>
                    <OldBalanceRow o={o} canUndo={can("accounts.post")} onUndone={async (text) => { setNote({ ok: true, text }); await reload(); nav.refresh(); }} onFail={setNote} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {st.payments.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-sm font-semibold text-neutral-700">{tr("Money received")}</h3>
              <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200 text-sm" data-testid="customer-payments">
                {st.payments.slice(0, 30).map((p) => (
                  <li key={`${p.voucherNo}-${p.billNo}`} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0">
                      <span className="block">{formatDay(p.paidOn, locale)}</span>
                      <span className="block truncate text-xs text-neutral-500">{p.advance ? tr("kept as their advance, for their next bills") : tr("for {bill}", { bill: p.old ? tr("Old balance") : p.billNo })}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <b className="block tabular-nums text-emerald-800">{rs(p.amount)}</b>
                      {p.advance?.undoable && can("payments.edit") && (
                        <UndoAdvance id={p.advance.id} amount={p.amount} onUndone={async (text) => { setNote({ ok: true, text }); await reload(); nav.refresh(); }} onFail={setNote} />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );

}

/** An old balance in the unpaid list: no bill to open; undo while nothing was paid against it. */
/** Money kept as an advance by mistake (₹5,000 typed for ₹500): undone while no bill has used it. */
function UndoAdvance({ id, amount, onUndone, onFail }: { id: number; amount: number; onUndone: (text: string) => Promise<void>; onFail: (n: Note) => void }) {
  const { tr } = useI18n();
  const fail = useFailure();
  const [busy, setBusy] = useState(false);
  async function undo() {
    if (!window.confirm(tr("Undo the {amount} kept as their advance? Use this only if it was entered by mistake: it counts as never received.", { amount: rs(amount) }))) return;
    setBusy(true);
    try {
      await send(`/api/payments/advances/${id}/undo`, "POST", { reason: "Entered by mistake" }, `Undo advance ${id}`);
      await onUndone(tr("The {amount} advance is undone.", { amount: rs(amount) }));
    } catch (x) {
      onFail(fail(x));
    } finally {
      setBusy(false);
    }
  }
  return <button type="button" disabled={busy} onClick={() => void undo()} className="text-xs text-neutral-500 underline hover:text-red-700" data-testid="advance-undo">{tr("Undo")}</button>;
}

function OldBalanceRow({ o, canUndo, onUndone, onFail }: { o: CustomerStatementDTO["open"][number]; canUndo: boolean; onUndone: (text: string) => Promise<void>; onFail: (n: Note) => void }) {
  const { tr, locale } = useI18n();
  const fail = useFailure();
  const [busy, setBusy] = useState(false);
  const extra = o.description.startsWith("Old balance: ") ? o.description.slice("Old balance: ".length) : null;
  async function undo() {
    if (!window.confirm(o.fromAdvance > 0 ? tr("Remove this old balance of {amount}? Use this only if it was entered by mistake. The {paid} their advance paid goes back to the advance.", { amount: rs(o.amount), paid: rs(o.fromAdvance) }) : tr("Remove this old balance of {amount}? Use this only if it was entered by mistake.", { amount: rs(o.amount) }))) return;
    setBusy(true);
    try {
      await send(`/api/payments/${o.dueId}/cancel`, "POST", { reason: "Entered by mistake" }, `Remove old balance ${o.billNo}`);
      await onUndone(tr("Old balance of {amount} removed.", { amount: rs(o.amount) }));
    } catch (x) {
      onFail(fail(x));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex w-full items-center gap-3 px-3 py-2.5" data-testid="open-old">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{tr("Old balance")} · {formatDayShort(o.billDate, locale)}</span>
        <span className="block truncate text-xs text-neutral-500">
          {o.paid > 0 && o.paid === o.fromAdvance ? tr("{amount} of {total} paid from their advance", { amount: rs(o.paid), total: rs(o.amount) }) : o.paid > 0 ? tr("{amount} of {total} paid", { amount: rs(o.paid), total: rs(o.amount) }) : tr("from before the app")}
          {extra && <> · {extra}</>}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-semibold tabular-nums">{rs(o.balance)}</span>
        {/* only what their advance paid is on it: undoing gives the advance back */}
        {canUndo && o.paid === o.fromAdvance && (
          <button type="button" disabled={busy} onClick={() => void undo()} className="text-xs text-neutral-500 underline hover:text-red-700" data-testid="old-undo">{tr("Undo")}</button>
        )}
      </span>
    </div>
  );
}

function OpenBillRow({ o, onOpen }: { o: CustomerStatementDTO["open"][number]; onOpen: (billNo: string) => void }) {
  const { tr, locale } = useI18n();
  const late = billLateness(o, todayIST());
  return (
    <button type="button" onClick={() => onOpen(o.billNo)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-neutral-50" data-testid={`open-${o.billNo}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{o.billNo} · {formatDayShort(o.billDate, locale)}</span>
        <span className="block text-xs text-neutral-500">
          {o.paid > 0 ? tr("{amount} of {total} paid", { amount: rs(o.paid), total: rs(o.amount) }) : tr("Bill {amount}", { amount: rs(o.amount) })}
          {" · "}
          <span className={LATENESS[late].text}>{late !== "on_time" ? tr("was due {date}", { date: formatDayShort(o.dueDate, locale) }) : tr("pay by {date}", { date: formatDayShort(o.dueDate, locale) })}</span>
          {o.promisedOn && <span className="text-sky-800"> · {tr("promised {date}", { date: formatDayShort(o.promisedOn, locale) })}</span>}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-semibold tabular-nums">{rs(o.balance)}</span>
        <Pill tone={LATENESS[late].tone}>{tr(LATENESS[late].label)}</Pill>
      </span>
    </button>
  );
}

/** "Late · ₹3,660 past due" in amber; "Very late · …" in red when a bill is more than twice past its time. */
export function LateText({ now, amount }: { now: Lateness | null; amount: number }) {
  const { tr } = useI18n();
  const l = LATENESS[now === "very_late" ? "very_late" : "late"];
  return <span className={`block text-xs font-medium ${l.text}`}>{tr(l.label)} · {tr("{amount} past due", { amount: rs(amount) })}</span>;
}
export function LatePill({ now, amount }: { now: Lateness | null; amount: number }) {
  const { tr } = useI18n();
  const l = LATENESS[now === "very_late" ? "very_late" : "late"];
  return <Pill tone={l.tone}>{tr(l.label)} · {tr("{amount} past due", { amount: rs(amount) })}</Pill>;
}

/** The reliability grade with what it is based on. */
function CreditCard({ credit: c }: { credit: CreditScore }) {
  const { tr } = useI18n();
  const promises = c.promisesKept + c.promisesBroken + c.promisesPartly;
  return (
    <section className="rounded-xl border border-neutral-200 px-4 py-3" data-testid="customer-credit">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold text-neutral-700">{tr("How they pay")}</h3>
        <GradeBadge credit={c} />
        {c.score !== null && <span className="text-xs text-neutral-500">{tr("{score} of 100", { score: c.score })}</span>}
      </div>
      <p className="mt-1 text-sm text-neutral-800">{tr(gradeLine(c))}</p>
      {c.reasons.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-neutral-600">
          {c.reasons.map((r) => <li key={r}>{tr(r)}</li>)}
        </ul>
      )}
      <dl className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg bg-emerald-50 px-2 py-1.5"><dt className="text-emerald-800">{tr("Promises kept")}</dt><dd className="text-base font-semibold text-emerald-900" data-testid="promises-kept">{c.promisesKept}</dd></div>
        <div className="rounded-lg bg-amber-50 px-2 py-1.5"><dt className="text-amber-900">{tr("Partly kept")}</dt><dd className="text-base font-semibold text-amber-900">{c.promisesPartly}</dd></div>
        <div className="rounded-lg bg-red-50 px-2 py-1.5"><dt className="text-red-800">{tr("Broken")}</dt><dd className="text-base font-semibold text-red-800" data-testid="promises-broken">{c.promisesBroken}</dd></div>
      </dl>
      <p className="mt-2 text-xs text-neutral-500">
        {c.avgDaysLate === null ? tr("No bill paid yet.") : c.avgDaysLate > 0 ? tr("Paid bills came {n} days late on average.", { n: c.avgDaysLate }) : tr("Paid bills came on time.")}
        {promises === 0 && ` ${tr("No promise has come due yet.")}`}
      </p>
    </section>
  );
}

// ---------------- customer groups and their prices ----------------

interface Revision {
  itemId: number;
  groupId: number | null;
  price: number;
  state: "past" | "current" | "upcoming";
}

/** Customer groups (an area or kind of buyer) and the price each pays per product. */
export function GroupsSheet({ setup, nav, onClose }: { setup: Setup; nav: Nav; onClose: () => void }) {
  const { tr } = useI18n();
  const { can } = useSession();
  const fail = useFailure();
  const [open, setOpen] = useState<number | "new" | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState<Note>(null);
  const edit = can("billing.edit");
  const current = typeof open === "number" ? setup.groups.find((g) => g.id === open) : undefined;
  if (current) return <GroupSheet key={current.id} group={current} setup={setup} nav={nav} onClose={() => setOpen(null)} />;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await send<{ group: ClientGroupDTO }>("/api/customer-groups", "POST", { name: name.trim(), nameLocal: null, notes: null, active: true }, `Add group ${name}`);
      setName("");
      setNote(null);
      nav.refresh();
      setOpen(r.group.id);
    } catch (x) {
      setNote(fail(x));
    }
  }
  return (
    <Sheet title={tr("Groups & prices")} onClose={onClose} testId="groups-sheet">
      <div className="space-y-4 p-4">
        <p className="text-sm text-neutral-600">{tr("Put customers who pay the same prices in a group, for example by area or kind of buyer. A customer without a group pays the standard price.")}</p>
        <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200">
          {setup.groups.map((g) => {
            const n = setup.customers.filter((c) => c.groupId === g.id).length;
            return (
              <li key={g.id}>
                <button type="button" onClick={() => setOpen(g.id)} className={`flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-neutral-50 ${g.active ? "" : "opacity-60"}`} data-testid={`group-row-${g.name}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{g.name}</span>
                    <span className="block truncate text-xs text-neutral-500">{n === 1 ? tr("1 customer") : tr("{n} customers", { n })}{g.notes ? ` · ${g.notes}` : ""}</span>
                  </span>
                  {!g.active && <Pill tone="grey">{tr("Inactive")}</Pill>}
                  <span aria-hidden className="text-neutral-400">›</span>
                </button>
              </li>
            );
          })}
          {setup.groups.length === 0 && <li className="px-4 py-6 text-center text-sm text-neutral-500">{tr("No groups yet.")}</li>}
        </ul>
        {edit && (
          <form onSubmit={add} className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder={tr("New group, e.g. Guntur shops")} aria-label={tr("New group name")} className={`${box} min-w-0 flex-1`} name="groupName" />
            <button type="submit" className={primaryBtn} data-testid="group-add">{tr("Add")}</button>
          </form>
        )}
        <Notice note={note} />
      </div>
    </Sheet>
  );
}

/** One group: its name and its price for each product (from today). */
function GroupSheet({ group, setup, nav, onClose }: { group: ClientGroupDTO; setup: Setup; nav: Nav; onClose: () => void }) {
  const { tr, unitLabel } = useI18n();
  const { can } = useSession();
  const fail = useFailure();
  const { data, reload } = useJson<{ revisions: Revision[] }>("/api/prices");
  const [f, setF] = useState({ name: group.name, notes: group.notes ?? "", active: group.active });
  const [vals, setVals] = useState<Record<number, string>>({});
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const editDetails = can("billing.edit");
  const editPrices = can("prices.edit");
  const own = new Map((data?.revisions ?? []).filter((r) => r.groupId === group.id && r.state === "current").map((r) => [r.itemId, r.price]));
  const changed = setup.products.filter((p) => {
    const v = vals[p.id];
    return v !== undefined && v.trim() !== "" && Number(v) !== own.get(p.id);
  });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setNote(null);
    const bad = changed.find((p) => !/^\d+(\.\d{1,2})?$/.test(vals[p.id].trim()));
    if (bad) return setNote({ ok: false, text: tr("Check the price of {name}.", { name: tr(bad.name) }) });
    setBusy(true);
    try {
      if (f.name.trim() !== group.name || f.notes.trim() !== (group.notes ?? "") || f.active !== group.active)
        await send(`/api/customer-groups/${group.id}`, "PUT", { name: f.name.trim(), nameLocal: group.nameLocal, notes: f.notes.trim() || null, active: f.active }, `Change group ${group.name}`);
      if (changed.length)
        await send("/api/prices", "POST", { effectiveFrom: todayIST(), groupId: group.id, note: null, prices: changed.map((p) => ({ itemId: p.id, price: Number(vals[p.id]) })) }, `Prices for ${group.name}`);
      setVals({});
      await reload();
      nav.refresh();
      setNote({ ok: true, text: tr("Saved.") });
    } catch (x) {
      setNote(fail(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={group.name} sub={tr("Customer group")} onClose={onClose} testId="group-sheet"
      footer={(editDetails || editPrices) && <button type="submit" form="group-form" disabled={busy} className={`${primaryBtn} w-full`} data-testid="group-save">{tr("Save")}</button>}>
      <form id="group-form" onSubmit={save} className="space-y-4 p-4">
        <fieldset disabled={!editDetails} className="space-y-3">
          <Field label={tr("Group name")}><input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} name="groupName" /></Field>
          <Field label={tr("Notes")}><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={field} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {tr("In use")}</label>
        </fieldset>
        <section>
          <h3 className="text-sm font-semibold text-neutral-700">{tr("Prices for this group")}</h3>
          <p className="mb-2 text-xs text-neutral-500">{tr("A new price applies to bills from today. Leave a price empty to use the standard price.")}</p>
          {!data ? (
            <Loading />
          ) : (
            <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200" data-testid="group-prices">
              {setup.products.map((p) => {
                const cur = own.get(p.id);
                return (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{tr(p.name)} <span className="text-xs font-normal text-neutral-500">/ {unitLabel(p.unit)}</span></span>
                      <span className="block text-xs text-neutral-500">{p.listPrice !== null ? tr("Standard {price}", { price: rs(p.listPrice) }) : tr("No standard price")}</span>
                    </span>
                    <input value={vals[p.id] ?? (cur !== undefined ? String(cur) : "")} disabled={!editPrices} onChange={(e) => setVals({ ...vals, [p.id]: e.target.value.replace(/[^\d.]/g, "") })}
                      inputMode="decimal" placeholder={p.listPrice !== null ? String(p.listPrice) : ""} aria-label={tr("Price of {name} for this group", { name: tr(p.name) })}
                      className={`${box} w-24 shrink-0 text-right tabular-nums`} data-testid={`group-price-${p.name}`} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <Notice note={note} />
      </form>
    </Sheet>
  );
}
