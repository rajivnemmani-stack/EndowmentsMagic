"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useBusiness, useSession } from "@/modules/identity/client";
import { APPROVALS_CHANGED, errorText, formatDateTime, formatDayShort, sendNow, todayIST, useI18n, useJson } from "@/modules/platform/client";
import type { TradeHomeDTO, TradeSummaryDTO } from "../types";
import type { Nav } from "./BillsScreen";
import { LatePill } from "./Customers";
import { GradeBadge, Loading, moneyBtn, Pill, primaryBtn, qty, rs, type Setup } from "./kit";

/** How the business is doing today and this month, what is running out and who owes most. */
export function TradeHome({ nav, setup }: { nav: Nav; setup: Setup | null }) {
  const { tr, locale, unitLabel } = useI18n();
  const { can } = useSession();
  // with the approvals module on, requests are decided on the Approvals screen instead
  const { ownerOks } = useBusiness();
  const { data, error } = useJson<TradeHomeDTO>(`/api/bills/home?r=${nav.rev}`);
  const [period, setPeriod] = useState<"today" | "month">("month");
  const today = todayIST();
  const s: TradeSummaryDTO | undefined = data?.[period];
  const products = new Map((setup?.products ?? []).map((p) => [p.id, p]));
  const credit = new Map((setup?.customers ?? []).map((c) => [c.id, c.credit]));

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-3 sm:p-4" data-testid="trade-home">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
        {can("billing.edit") && (
          <button type="button" onClick={() => nav.go({ new: "bill" })} className={`${primaryBtn} py-3 text-base sm:px-6`} data-testid="home-new-bill">
            <span aria-hidden className="text-lg leading-none">+</span> {tr("New bill")}
          </button>
        )}
        {can("payments.edit") && (
          <button type="button" onClick={() => nav.go({ new: "money" })} className={`${moneyBtn} py-3 text-base sm:px-6`} data-testid="home-money">
            <span aria-hidden className="text-lg leading-none">₹</span> {tr("Money received")}
          </button>
        )}
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
      {ownerOks && can("users.manage") && <WaitingForOk onDecided={nav.refresh} />}
      {!data || !s ? (
        <Loading />
      ) : (
        <>
          <section aria-label={tr("How the business is doing")}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-neutral-300 bg-white p-0.5 text-sm" role="group">
                {(["today", "month"] as const).map((p) => (
                  <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
                    className={`rounded-md px-3 py-1.5 ${period === p ? "bg-neutral-900 font-semibold text-white" : "text-neutral-700"}`}>
                    {p === "today" ? tr("Today") : tr("This month")}
                  </button>
                ))}
              </div>
              <span className="truncate text-xs text-neutral-500">
                {period === "today" ? formatDayShort(today, locale) : `${formatDayShort(s.from, locale)} - ${formatDayShort(s.to, locale)}`}
              </span>
            </div>
            <div className={`grid grid-cols-2 gap-2 sm:gap-3 ${data.seesProfit ? "lg:grid-cols-4" : ""}`} data-testid="home-tiles">
              <Tile label={tr("Sales")} value={rs(s.sales)} note={s.billCount === 1 ? tr("1 bill") : tr("{n} bills", { n: s.billCount })} />
              {data.seesProfit && <Tile label={tr("Profit")} value={rs(s.profit)} tone={s.profit < 0 ? "bad" : "good"} note={tr("after cost {cost} and expenses {exp}", { cost: rs(s.costOfGoods), exp: rs(s.expenses) })} />}
              <Tile label={tr("Money received")} value={rs(s.received)} />
              {data.seesProfit && <Tile label={tr("Stock value")} value={rs(s.stockValue)} note={tr("at cost price")} />}
            </div>
          </section>

          <div className={`grid gap-4 ${data.owedToVendors > 0 ? "sm:grid-cols-2" : ""}`}>
          <button type="button" onClick={() => nav.go({ tab: "customers", filter: "owe" })} data-testid="home-owed"
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-left hover:bg-neutral-50">
            <span>
              <span className="block text-sm text-neutral-600">{tr("Customers owe you")}</span>
              <span className="block text-2xl font-semibold tabular-nums">{rs(s.toReceive)}</span>
            </span>
            {s.overdue > 0 && (
              <span className="text-right">
                <span className="block text-xs text-neutral-500">{tr("late")}</span>
                <span className="block font-semibold tabular-nums text-amber-800">{rs(s.overdue)}</span>
              </span>
            )}
          </button>
          {data.owedToVendors > 0 && (() => {
            const inner = (
              <>
                <span>
                  <span className="block text-sm text-neutral-600">{tr("You owe vendors")}</span>
                  <span className="block text-2xl font-semibold tabular-nums">{rs(data.owedToVendors)}</span>
                </span>
                <span className="text-sm text-neutral-500">{tr("for stock on credit")}</span>
              </>
            );
            const box = "flex w-full items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-left";
            // a link only for those who can open Money spent
            return can("accounts.view")
              ? <Link href="/spent" data-testid="home-vendors-owed" className={`${box} hover:bg-neutral-50`}>{inner}</Link>
              : <div data-testid="home-vendors-owed" className={box}>{inner}</div>;
          })()}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-neutral-200 bg-white" data-testid="home-owing">
              <h2 className="border-b border-neutral-100 px-4 py-2.5 text-sm font-semibold">{tr("Who owes most")}</h2>
              {s.customers.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-neutral-500">{tr("Nobody owes you money.")}</p>
              ) : (
                <ul className="divide-y divide-neutral-100">
                  {s.customers.slice(0, 6).map((c) => (
                    <li key={c.clientId}>
                      <button type="button" onClick={() => nav.go({ customer: c.clientId })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-neutral-50">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{c.name}</span>
                          <span className="flex flex-wrap gap-1 pt-0.5">
                            {credit.get(c.clientId) && <GradeBadge credit={credit.get(c.clientId)!} />}
                            {c.overdue > 0 && <LatePill now={credit.get(c.clientId)?.now ?? "late"} amount={c.overdue} />}
                            {c.promisedOn && <Pill tone="blue">{tr("promised {date}", { date: formatDayShort(c.promisedOn, locale) })}</Pill>}
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums">{rs(c.balance)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-xl border border-neutral-200 bg-white" data-testid="home-low-stock">
              <h2 className="border-b border-neutral-100 px-4 py-2.5 text-sm font-semibold">{tr("Running low")}</h2>
              {data.lowStock.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-neutral-500">{tr("Enough stock of everything.")}</p>
              ) : (
                <ul className="divide-y divide-neutral-100">
                  {data.lowStock.map((l) => (
                    <li key={l.itemId} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{tr(l.name)}</span>
                        <span className="block text-xs text-neutral-500">
                          {l.soldLast30 > 0 ? tr("sold {qty} {unit} in 30 days", { qty: qty(l.soldLast30), unit: unitLabel(l.unit) }) : tr("not sold lately")}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className={`block font-semibold tabular-nums ${l.onHand <= 0 ? "text-red-700" : "text-amber-800"}`}>
                          {l.onHand <= 0 ? tr("None left") : `${qty(l.onHand)} ${unitLabel(products.get(l.itemId)?.unit ?? l.unit)}`}
                        </span>
                        {l.onHand > 0 && l.daysLeft !== null && <span className="block text-xs text-neutral-500">{tr("about {n} days", { n: l.daysLeft })}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "good" | "bad" }) {
  return (
    <div className="min-w-0 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 sm:px-4 sm:py-3">
      <div className="truncate text-xs text-neutral-500 sm:text-sm">{label}</div>
      <div className={`truncate text-xl font-semibold tabular-nums sm:text-2xl ${tone === "bad" ? "text-red-700" : tone === "good" ? "text-emerald-800" : "text-neutral-900"}`}>{value}</div>
      {note && <div className="text-xs leading-snug text-neutral-500">{note}</div>}
    </div>
  );
}

interface Asked {
  id: number;
  title: string;
  requestedByName: string;
  requestedAt: string;
  after: [string, string | number | null][] | null;
}

/** What the staff asked for and waits for the owner's OK (e.g. stock marked damaged). */
function WaitingForOk({ onDecided }: { onDecided: () => void }) {
  const { tr, locale, unitLabel } = useI18n();
  const { data, reload } = useJson<{ requests: Asked[] }>("/api/approvals?box=todo");
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // a new ask shows up while Home is open: every minute, when he comes back to the app, and when he taps the bell
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const timer = setInterval(again, 60_000);
    window.addEventListener(APPROVALS_CHANGED, again);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearInterval(timer);
      window.removeEventListener(APPROVALS_CHANGED, again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [reload]);
  const asked = data?.requests ?? [];
  // an OK that could not go through (say the stock was sold meanwhile) says why, even once the list is empty
  if (!asked.length && !err) return null;
  async function decide(id: number, approve: boolean) {
    setBusy(id);
    setErr(null);
    try {
      const r = await sendNow<{ request: { status: string; error: string | null } }>(`/api/approvals/${id}/decide`, "POST", { approve, note: null });
      if (r?.request.status === "failed") setErr(tr("It could not be done: {reason}", { reason: tr(r.request.error ?? "") }));
      await reload();
      window.dispatchEvent(new Event(APPROVALS_CHANGED));
      onDecided();
    } catch (e) {
      setErr(tr(errorText(e)));
    } finally {
      setBusy(null);
    }
  }
  const field = (a: Asked, k: string) => a.after?.find(([key]) => key === k)?.[1] ?? null;
  return (
    <section className="rounded-xl border border-amber-300 bg-amber-50" data-testid="home-asked">
      {asked.length > 0 && <h2 className="border-b border-amber-200 px-4 py-2 text-sm font-semibold text-amber-900">{tr("Waiting for your OK")}</h2>}
      <ul className="divide-y divide-amber-200">
        {asked.map((a) => {
          const product = field(a, "Product");
          const reason = field(a, "Reason");
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-testid={`asked-${a.id}`}>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {product !== null
                    ? tr("{name} marked {qty} {product} as damaged / given free", { name: a.requestedByName, qty: `${field(a, "Quantity") ?? ""} ${unitLabel(String(field(a, "Unit") ?? ""))}`.trim(), product: String(product) })
                    : tr(a.title)}
                </span>
                <span className="block text-xs text-neutral-600">
                  {formatDateTime(a.requestedAt, locale)}
                  {reason ? ` · ${reason}` : ""}
                </span>
              </span>
              <button type="button" disabled={busy !== null} onClick={() => void decide(a.id, false)} className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm disabled:opacity-50" data-testid="asked-no">{tr("Not OK")}</button>
              <button type="button" disabled={busy !== null} onClick={() => void decide(a.id, true)} className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="asked-ok">{tr("OK")}</button>
            </li>
          );
        })}
      </ul>
      {err && (
        <div className={`flex items-start gap-3 px-4 ${asked.length ? "pb-3" : "py-3"}`}>
          <p role="alert" className="min-w-0 flex-1 text-sm text-red-700">{err}</p>
          <button type="button" onClick={() => setErr(null)} className="shrink-0 text-sm text-neutral-600 underline" data-testid="asked-dismiss">{tr("OK")}</button>
        </div>
      )}
    </section>
  );
}
