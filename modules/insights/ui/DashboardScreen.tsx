"use client";
import { useMemo, useState } from "react";
import type { DashboardDTO, EntityMetrics, Grain } from "../dashboard";
import { addDays, downloadFile, msg, toCsv, todayIST, useI18n, useJson } from "@/modules/platform/client";
import { RequirePermission, useSession } from "@/modules/identity/client";
import { BarList, INK, LineChart, SERIES, SplitBars, inr } from "./charts";

/**
 * EO dashboard: every temple / entity the person can see, one by one and added up, for a day,
 * week, month or financial year. Numbers are read-only; tap a temple name to work in it.
 */
export function DashboardScreen() {
  return (
    <RequirePermission permission="dashboard.view">
      <Dashboard />
    </RequirePermission>
  );
}

const GRAIN_LABEL: Record<Grain, string> = { day: msg("Day"), week: msg("Week"), month: msg("Month"), year: msg("Year (FY)") };
const TREND_TITLE: Record<Grain, string> = { day: msg("Day by day, last {n}"), week: msg("Week by week, last {n}"), month: msg("Month by month, last {n}"), year: msg("Financial year by year, last {n}") };
const STEP: Record<Grain, (d: string, dir: number) => string> = {
  day: (d, k) => addDays(d, k),
  week: (d, k) => addDays(d, 7 * k),
  month: (d, k) => {
    const [y, m] = d.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1 + k, 1));
    return t.toISOString().slice(0, 10);
  },
  year: (d, k) => `${+d.slice(0, 4) + k}${d.slice(4)}`,
};
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
/** sales against what should have been sold by now */
const paceStatus = (sales: number, due: number) => (sales >= due ? "good" : sales >= due * 0.9 ? "warning" : "critical");

function Dashboard() {
  const { me, switchEntity } = useSession();
  const { tr, locale, unitLabel } = useI18n();
  /** the server's period labels ("1 Nov – 6 Nov", "Week of 1 Dec") with month names translated */
  const period = (label: string) => tr(label.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (m) => tr(m)));
  const today = todayIST();
  const [grain, setGrain] = useState<Grain>("month");
  const [date, setDate] = useState(today);
  const [entity, setEntity] = useState<number | 0>(0);
  const { data: d, error: err } = useJson<DashboardDTO>(`/api/dashboard?grain=${grain}&date=${date}${entity ? `&entity=${entity}` : ""}`);

  /** colour follows the entity (fixed order of all entities the person has), never its rank */
  const colorOf = useMemo(() => {
    const ids = (me?.entities ?? []).map((e) => e.id);
    return (id: number) => SERIES[Math.max(0, ids.indexOf(id)) % SERIES.length];
  }, [me]);

  const total = useMemo(() => {
    if (!d) return null;
    const s = (f: (e: EntityMetrics) => number) => d.entities.reduce((a, e) => a + f(e), 0);
    return {
      sales: s((e) => e.sales),
      prev: s((e) => e.salesPrev),
      projection: d.entities[0]?.projection === null ? null : s((e) => e.projection ?? 0),
      purchases: s((e) => e.purchases),
      donations: s((e) => e.donations),
      wastage: s((e) => e.wastage),
      openPos: s((e) => e.openPos),
      openPoValue: s((e) => e.openPoValue),
      expected: s((e) => e.daysExpected),
      closed: s((e) => e.daysClosed),
    };
  }, [d]);

  const atLatest = STEP[grain](date, 1) > today && grain !== "day" ? true : grain === "day" && date >= today;
  const many = (d?.entities.length ?? 0) > 1;

  function exportCsv() {
    if (!d) return;
    const header = [tr("Entity"), tr("Period"), tr("Sales"), tr("Sales {period}", { period: period(d.prevLabel) }), tr("Projection"), tr("Achieved %"), tr("Purchases"), tr("Donations (in kind)"), tr("Expired / wasted"), tr("Production runs"), tr("Open purchase orders"), tr("Days closed"), tr("Days expected")];
    const rows = d.entities.map((e) => [
      tr(e.name), period(d.label), Math.round(e.sales), Math.round(e.salesPrev), e.projection === null ? "" : Math.round(e.projection), e.projection ? pct(e.sales, e.projection) : "",
      Math.round(e.purchases), Math.round(e.donations), Math.round(e.wastage), e.productionRuns, e.openPos, e.daysClosed, e.daysExpected,
    ]);
    downloadFile(`dashboard-${grain}-${d.from}.csv`, toCsv(header, rows), "text/csv");
  }

  // what the "days closed" count is made of: days gone by so far, one sheet per temple per day
  const dayCount = d?.entities[0]?.daysExpected ?? 0;
  const lastDay = d && d.to > today ? today : d?.to;
  const closedNote = !d || !total ? "" : [
    d.partial && d.grain !== "day" && lastDay
      ? tr("{days} days so far, up to {date}", { days: dayCount, date: new Date(`${lastDay}T00:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" }) })
      : dayCount === 1 ? tr("1 day") : tr("{days} days", { days: dayCount }),
    ...(many ? [tr("× {n} temples", { n: d.entities.length })] : []),
    "·",
    total.expected - total.closed > 0 ? tr("{n} not closed", { n: total.expected - total.closed }) : tr("all days closed"),
  ].join(" ");

  return (
    <div className="flex flex-1 flex-col" style={{ background: "#f9f9f9" }}>
      {/* filters: one row above the charts */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-neutral-200 bg-white px-4 py-2 text-sm">
        <div className="flex rounded-md border border-neutral-300 p-0.5" role="radiogroup" aria-label={tr("Period")}>
          {(Object.keys(GRAIN_LABEL) as Grain[]).map((g) => (
            <button key={g} type="button" role="radio" aria-checked={grain === g} onClick={() => setGrain(g)} data-testid={`grain-${g}`}
              className={`rounded px-3 py-1 ${grain === g ? "bg-neutral-800 font-semibold text-white" : "text-neutral-700 hover:bg-neutral-100"}`}>
              {tr(GRAIN_LABEL[g])}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label={tr("Previous period")} onClick={() => setDate(STEP[grain](date, -1))} className="rounded px-2 py-1 hover:bg-neutral-100">◀</button>
          <span className="min-w-36 text-center font-semibold" data-testid="dash-period">{d ? period(d.label) : "…"}</span>
          <button type="button" aria-label={tr("Next period")} disabled={atLatest} onClick={() => setDate(STEP[grain](date, 1) > today ? today : STEP[grain](date, 1))} className="rounded px-2 py-1 hover:bg-neutral-100 disabled:opacity-30">▶</button>
          {date !== today && <button type="button" onClick={() => setDate(today)} className="ml-1 text-xs text-brand underline">{tr("Now")}</button>}
        </div>
        <select value={entity} onChange={(e) => setEntity(Number(e.target.value))} aria-label={tr("Temple / entity")} className="rounded border border-neutral-300 px-2 py-1.5" data-testid="dash-entity">
          <option value={0}>{tr("All temples / entities ({n})", { n: me?.entities.length ?? 0 })}</option>
          {(me?.entities ?? []).map((e) => <option key={e.id} value={e.id}>{tr(e.name)}</option>)}
        </select>
        <button type="button" onClick={exportCsv} className="ml-auto rounded border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50">{tr("⬇ Excel (CSV)")}</button>
        <button type="button" onClick={() => window.print()} className="rounded border border-neutral-300 px-3 py-1.5 hover:bg-neutral-50 print:hidden">{tr("🖨 Print")}</button>
      </div>

      {err && <p role="alert" className="m-4 rounded bg-red-50 p-3 text-red-700">{tr(err)}</p>}
      {!d || !total ? (
        <div className="m-4 h-64 animate-pulse rounded-lg bg-white" />
      ) : (
        <main className="mx-auto w-full max-w-7xl space-y-4 p-4">
          {/* headline figures */}
          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label={tr("Key figures")}>
            <Tile id="sales" label={d.partial ? tr("Sales so far") : tr("Sales")} value={inr(total.sales)} exact={inr(total.sales, true)} delta={pct(total.sales - total.prev, total.prev)} deltaLabel={tr("vs {period}", { period: period(d.prevLabel) })} />
            {total.projection !== null ? (
              <Tile id="projection" label={tr("Of projection")} value={total.projection ? `${pct(total.sales, total.projection)}%` : "—"}
                exact={d.partial && total.projection ? tr("on pace: {pct}% · {amount} projected", { pct: pct(total.sales, total.projection * d.elapsedShare) ?? 0, amount: inr(total.projection) }) : tr("{sales} of {amount} projected", { sales: inr(total.sales), amount: inr(total.projection) })}
                status={!total.projection ? undefined : paceStatus(total.sales, total.projection * (d.partial ? d.elapsedShare : 1))} />
            ) : (
              <Tile id="production" label={tr("Production runs")} value={String(d.entities.reduce((a, e) => a + e.productionRuns, 0))} exact={tr("batches made")} />
            )}
            <Tile id="purchases" label={tr("Purchases")} value={inr(total.purchases)} exact={tr("goods bought from vendors")} />
            <Tile id="donated" label={tr("Donated goods")} value={inr(total.donations)} exact={tr("estimated value of donated goods")} />
            <Tile id="wasted" label={tr("Wasted")} value={inr(total.wastage)} exact={tr("stock written off")} status={total.wastage > 0 ? "warning" : "good"} />
            <Tile id="days-closed" label={tr("Days closed")} value={`${total.closed} / ${total.expected}`} exact={closedNote}
              status={total.expected === 0 ? undefined : total.closed >= total.expected ? "good" : total.closed >= total.expected * 0.9 ? "warning" : "critical"} />
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title={tr("Sales trend")} subtitle={tr(TREND_TITLE[grain], { n: d.buckets.length })} className="lg:col-span-2">
              <LineChart lastPartial={d.partial} labels={d.buckets.map((b) => period(b.label.replace("Week of ", "")))}
                series={d.entities.map((e) => ({ name: tr(e.name), color: colorOf(e.id), values: e.trend }))} />
            </Card>
            <Card title={tr("Best-selling products")} subtitle={tr("{period} · by value", { period: period(d.label) })}>
              {d.topProducts.length ? (
                <BarList rows={d.topProducts.slice(0, 8).map((p) => ({ key: p.name, label: tr(p.name), value: p.amount, color: SERIES[0], detail: tr("{qty} {unit} sold", { qty: Math.round(p.qty).toLocaleString("en-IN"), unit: unitLabel(p.unit) }) }))} />
              ) : <Empty />}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {many && (
              <Card title={tr("Sales by temple")} subtitle={total.projection !== null ? tr("{period} · black mark = projection", { period: period(d.label) }) : period(d.label)}>
                <BarList rows={[...d.entities].sort((a, b) => b.sales - a.sales).map((e) => ({
                  key: e.id, label: tr(e.name), value: e.sales, color: colorOf(e.id), target: e.projection,
                  detail: e.projection ? tr("{pct}% of projection {amount}", { pct: pct(e.sales, e.projection) ?? 0, amount: inr(e.projection) }) : undefined,
                }))} />
              </Card>
            )}
            <Card title={tr("Materials received")} subtitle={tr("{period} · bought vs donated", { period: period(d.label) })}>
              {d.entities.some((e) => e.purchases + e.donations > 0) ? (
                <SplitBars parts={{ a: tr("Bought"), b: tr("Donated") }} rows={d.entities.map((e) => ({ key: e.id, label: tr(e.name), a: e.purchases, b: e.donations }))} />
              ) : <Empty />}
            </Card>
            <Card title={tr("Needs attention")} subtitle={tr("right now")}>
              <ul className="space-y-2 text-sm">
                {d.entities.map((e) => {
                  const missing = e.daysExpected - e.daysClosed;
                  return (
                    <li key={e.id} className="rounded border border-neutral-100 px-3 py-2">
                      <div className="mb-1 flex items-center gap-2 font-medium">
                        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(e.id) }} aria-hidden />
                        {tr(e.name)}
                      </div>
                      <div className="text-xs" style={{ color: INK.secondary }}>
                        {missing > 0 ? <span className="text-red-700">{missing > 1 ? tr("⚠ {n} sales days not closed", { n: missing }) : tr("⚠ 1 sales day not closed")}</span> : <span className="text-green-800">{tr("✓ sales days closed")}</span>}
                        {" · "}
                        {!e.openPos ? tr("no orders pending") : e.openPos > 1 ? tr("{n} purchase orders awaiting goods ({amount})", { n: e.openPos, amount: inr(e.openPoValue) }) : tr("1 purchase order awaiting goods ({amount})", { amount: inr(e.openPoValue) })}
                        {e.wastage > 0 && <> · <span className="text-amber-800">{tr("⚠ {amount} written off", { amount: inr(e.wastage) })}</span></>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>

          {/* the same numbers as a table (also the accessible view) */}
          <Card title={tr("Temple-wise summary")} subtitle={period(d.label)}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="dash-table">
                <thead className="text-left text-xs uppercase tracking-wide" style={{ color: INK.secondary }}>
                  <tr>
                    {[tr("Temple / entity"), tr("Sales"), tr("Change vs {period}", { period: period(d.prevLabel) }), ...(total.projection !== null ? [tr("Projection"), tr("Achieved")] : []), tr("Purchases"), tr("Donations"), tr("Wasted"), tr("Days closed"), ""].map((h, i) => (
                      <th key={i} className={`border-b border-neutral-200 px-2 py-2 ${i === 0 ? "" : "text-right"}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {d.entities.map((e) => <Row key={e.id} e={e} prevLabel={period(d.prevLabel)} color={colorOf(e.id)} onOpen={e.id === me?.entity.id ? undefined : () => void switchEntity(e.id)} />)}
                  {many && (
                    <tr className="font-semibold">
                      <td className="border-t-2 border-neutral-300 px-2 py-2">{tr("All together")}</td>
                      <td className="border-t-2 border-neutral-300 px-2 py-2 text-right">{inr(total.sales, true)}</td>
                      <td className="border-t-2 border-neutral-300 px-2 py-2 text-right"><Delta v={pct(total.sales - total.prev, total.prev)} /></td>
                      {total.projection !== null && <>
                        <td className="border-t-2 border-neutral-300 px-2 py-2 text-right">{inr(total.projection, true)}</td>
                        <td className="border-t-2 border-neutral-300 px-2 py-2 text-right">{total.projection ? `${pct(total.sales, total.projection)}%` : "—"}</td>
                      </>}
                      <td className="border-t-2 border-neutral-300 px-2 py-2 text-right">{inr(total.purchases, true)}</td>
                      <td className="border-t-2 border-neutral-300 px-2 py-2 text-right">{inr(total.donations, true)}</td>
                      <td className="border-t-2 border-neutral-300 px-2 py-2 text-right">{inr(total.wastage, true)}</td>
                      <td className="border-t-2 border-neutral-300 px-2 py-2 text-right">{total.closed} / {total.expected}</td>
                      <td className="border-t-2 border-neutral-300" />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </main>
      )}
    </div>
  );
}

function Row({ e, prevLabel, color, onOpen }: { e: EntityMetrics; prevLabel: string; color: string; onOpen?: () => void }) {
  const { tr } = useI18n();
  const c = "border-b border-neutral-100 px-2 py-2 text-right";
  return (
    <tr>
      <td className="border-b border-neutral-100 px-2 py-2">
        <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: color }} aria-hidden />
        {tr(e.name)}
      </td>
      <td className={c}>{inr(e.sales, true)}</td>
      <td className={c} title={`${prevLabel}: ${inr(e.salesPrev, true)}`}><Delta v={pct(e.sales - e.salesPrev, e.salesPrev)} /></td>
      {e.projection !== null && <>
        <td className={c}>{inr(e.projection, true)}</td>
        <td className={c}>{e.projection ? `${pct(e.sales, e.projection)}%` : "—"}</td>
      </>}
      <td className={c}>{inr(e.purchases, true)}</td>
      <td className={c}>{inr(e.donations, true)}</td>
      <td className={c}>{inr(e.wastage, true)}</td>
      <td className={c}>{e.daysClosed} / {e.daysExpected}</td>
      <td className="border-b border-neutral-100 px-2 py-2 text-right">
        {onOpen && <button type="button" onClick={onOpen} className="text-xs text-brand underline print:hidden">{tr("Work in it →")}</button>}
      </td>
    </tr>
  );
}

function Delta({ v }: { v: number | null }) {
  if (v === null) return <span style={{ color: INK.secondary }}>—</span>;
  const up = v >= 0;
  return <span style={{ color: up ? "#006c10" : "#b42318" }}>{up ? "▲" : "▼"} {Math.abs(v)}%</span>;
}

const STATUS = {
  good: { color: "#0aac23", icon: "✓", label: msg("On track") },
  warning: { color: "#fbb315", icon: "!", label: msg("Watch") },
  critical: { color: "#dc3c3d", icon: "✕", label: msg("Behind") },
} as const;

function Tile({ id, label, value, exact, delta, deltaLabel, status }: {
  id: string;
  label: string;
  value: string;
  exact?: string;
  delta?: number | null;
  deltaLabel?: string;
  status?: keyof typeof STATUS;
}) {
  const { tr } = useI18n();
  return (
    <div className="rounded-lg border border-black/10 bg-white px-4 py-3" data-testid={`tile-${id}`}>
      <div className="flex flex-wrap items-center gap-x-2 text-xs" style={{ color: INK.secondary }}>
        <span>{label}</span>
        {status && (
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px]" style={{ color: INK.primary }}>
            <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ background: STATUS[status].color }} aria-hidden>{STATUS[status].icon}</span>
            {tr(STATUS[status].label)}
          </span>
        )}
      </div>
      <div className="mt-1 text-2xl font-semibold" style={{ color: INK.primary }}>{value}</div>
      {delta !== undefined && (
        <div className="text-xs"><Delta v={delta} /> <span style={{ color: INK.secondary }}>{deltaLabel}</span></div>
      )}
      {exact && delta === undefined && <div className="text-xs leading-snug" style={{ color: INK.secondary }}>{exact}</div>}
    </div>
  );
}

function Card({ title, subtitle, children, className = "" }: { title: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-black/10 bg-white p-4 ${className}`} aria-label={title}>
      <h2 className="text-sm font-semibold" style={{ color: INK.primary }}>{title}</h2>
      {subtitle && <p className="mb-3 text-xs" style={{ color: INK.secondary }}>{subtitle}</p>}
      {children}
    </section>
  );
}

function Empty() {
  const { tr } = useI18n();
  return <p className="py-8 text-center text-sm" style={{ color: INK.secondary }}>{tr("Nothing in this period.")}</p>;
}
