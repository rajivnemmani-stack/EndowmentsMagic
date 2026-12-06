"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { downloadFile, fillNodes, formatDay, formatDayShort, formatRupees, msg, toCsv, todayIST, useI18n, useJson, whatsappText } from "@/modules/platform/client";
import { paymentsOverview, type PartyStanding } from "../overview";
import type { DueDirection, DueDTO } from "../types";

/** two fixed series (reference palette slots 1 and 2): colour follows the direction, never rank */
const COLOR: Record<DueDirection, string> = { receive: "#257de0", pay: "#f47230" };
const NAME: Record<DueDirection, string> = { receive: msg("To receive (clients)"), pay: msg("To pay (vendors)") };
const INK = { primary: "#191919", secondary: "#666666", grid: "#e7e7e7" };
/** ₹ in Indian units for chart labels: 950 · 12.4 K · 3.2 L · 1.05 Cr */
const inr = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`;
  if (a >= 1e3) return `₹${(n / 1e3).toFixed(1)} K`;
  return `₹${Math.round(n)}`;
};

/**
 * Payments dashboard: dues and overdues for clients and vendors side by side — headline figures,
 * aging, what falls due in the next four weeks, who owes / is owed the most, and the late list.
 */
export function PaymentsDashboard() {
  const { tr, locale } = useI18n();
  const { data, error: err } = useJson<{ dues: DueDTO[] }>("/api/payments/overview");
  const dues = data?.dues ?? null;
  const today = todayIST();
  const o = useMemo(() => (dues ? paymentsOverview(dues, today) : null), [dues, today]);

  if (err) return <p role="alert" className="m-6 rounded bg-red-50 px-3 py-2 text-red-700">{tr(err)}</p>;
  if (!o) return <div className="flex-1 animate-pulse bg-neutral-50" />;
  const nothing = o.openCount.receive + o.openCount.pay === 0;
  const weekLabel = (w: (typeof o.weeks)[number], i: number) => (i === 0 ? tr(w.label) : `${formatDayShort(w.from, locale)} – ${formatDayShort(w.to, locale)}`);
  const ways = { receive: tr("To receive"), pay: tr("To pay") };

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto bg-neutral-50 p-4" data-testid="pay-dashboard">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label={tr("To receive from clients")} value={o.outstanding.receive} note={tr("{n} open", { n: o.openCount.receive })} href="/payments?tab=receive" testid="dash-receive" />
        <Tile label={tr("Clients overdue")} value={o.overdue.receive} note={tr("{n} late", { n: o.overdueCount.receive })} bad={o.overdue.receive > 0} href="/payments?tab=receive&filter=overdue" testid="dash-receive-overdue" />
        <Tile label={tr("To pay vendors")} value={o.outstanding.pay} note={tr("{n} open", { n: o.openCount.pay })} href="/payments?tab=pay" testid="dash-pay" />
        <Tile label={tr("Vendors overdue")} value={o.overdue.pay} note={tr("{n} late", { n: o.overdueCount.pay })} bad={o.overdue.pay > 0} href="/payments?tab=pay&filter=overdue" testid="dash-pay-overdue" />
      </div>
      <p className="rounded-lg border border-neutral-200 bg-white px-4 py-2.5 text-sm" data-testid="dash-net">
        {fillNodes(o.net >= 0 ? tr("Net position: {amount} more to come in than to go out.") : tr("Net position: {amount} more to go out than to come in."), {
          amount: <b className={o.net >= 0 ? "text-emerald-800" : "text-red-700"}>{formatRupees(Math.abs(o.net))}</b>,
        })}{" "}
        {fillNodes(tr("Due in the next 7 days: {receive} to receive, {pay} to pay."), { receive: <b>{formatRupees(o.dueThisWeek.receive)}</b>, pay: <b>{formatRupees(o.dueThisWeek.pay)}</b> })}
      </p>

      {nothing ? (
        <p className="rounded-lg border border-dashed border-neutral-300 bg-white p-10 text-center text-neutral-500">
          {fillNodes(tr("No open dues. Record bills under {receive} or {pay}."), {
            receive: <Link href="/payments?tab=receive" className="text-brand underline">{ways.receive}</Link>,
            pay: <Link href="/payments?tab=pay" className="text-brand underline">{ways.pay}</Link>,
          })}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card file="How late (aging)" title={tr("How late (aging)")} subtitle={tr("Open balance by how long past the due date")}
              csv={() => [[tr("Age"), ways.receive, ways.pay], ...o.aging.map((a) => [tr(a.label), a.receive, a.pay])]}>
              <PairedBars rows={o.aging.map((a) => ({ key: a.key, label: tr(a.label), receive: a.receive, pay: a.pay }))} />
            </Card>
            <Card file="Coming due — next 4 weeks" title={tr("Coming due — next 4 weeks")} subtitle={tr("Plan cash: what falls due each week")}
              csv={() => [[tr("Week"), ways.receive, ways.pay], ...o.weeks.map((w) => [tr("{from} to {to}", { from: w.from, to: w.to }), w.receive, w.pay])]}>
              <PairedBars rows={o.weeks.map((w, i) => ({ key: w.from, label: weekLabel(w, i), receive: w.receive, pay: w.pay }))} />
            </Card>
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <PartyTable direction="receive" rows={o.parties.filter((p) => p.direction === "receive")} />
            <PartyTable direction="pay" rows={o.parties.filter((p) => p.direction === "pay")} />
          </div>
          <Card file={`Overdue dues (${o.late.length})`} title={tr("Overdue dues ({n})", { n: o.late.length })} subtitle={tr("Latest first — follow these up")}
            csv={() => [[tr("Due no"), tr("Type"), tr("Party"), tr("For"), tr("Due date"), tr("Days late"), tr("Balance")], ...o.late.map((d) => [d.docNo, ways[d.direction], d.partyName, d.description, d.dueDate, d.daysLate, d.balance])]}>
            {o.late.length === 0 ? (
              <p className="py-6 text-center text-sm text-emerald-800">{tr("Nothing is overdue. 🎉")}</p>
            ) : (
              <table className="w-full text-sm" data-testid="dash-late">
                <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
                  <tr><th className="py-1.5">{tr("Due date")}</th><th>{tr("Party")}</th><th>{tr("For")}</th><th className="text-right">{tr("Days late")}</th><th className="text-right">{tr("Balance")}</th></tr>
                </thead>
                <tbody>
                  {o.late.slice(0, 15).map((d) => (
                    <tr key={d.id} className="border-t border-neutral-100">
                      <td className="py-1.5 whitespace-nowrap">{formatDay(d.dueDate, locale)}<div className="font-mono text-xs text-neutral-400">{d.docNo}</div></td>
                      <td><Dot dir={d.direction} />{d.partyName}<div className="text-xs text-neutral-500">{d.direction === "pay" ? tr("we pay") : tr("pays us")}</div></td>
                      <td className="max-w-56 truncate" title={d.description}>{d.description}</td>
                      <td className="text-right font-semibold tabular-nums text-red-700">{d.daysLate}</td>
                      <td className="text-right font-semibold tabular-nums">{formatRupees(d.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {o.late.length > 15 && <p className="pt-2 text-xs text-neutral-500">{tr("Showing the 15 latest; download CSV for all {n}.", { n: o.late.length })}</p>}
          </Card>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, note, bad, href, testid }: { label: string; value: number; note: string; bad?: boolean; href: string; testid: string }) {
  return (
    <Link href={href} data-testid={testid} className={`block rounded-lg border bg-white px-4 py-3 hover:shadow-sm ${bad ? "border-red-200" : "border-neutral-200"}`}>
      <div className="text-xs uppercase tracking-wide text-neutral-500">{label}</div>
      <div className={`text-2xl font-semibold tabular-nums ${bad ? "text-red-700" : "text-neutral-900"}`}>{formatRupees(value)}</div>
      <div className="text-xs text-neutral-500">{bad ? "⚠ " : ""}{note} →</div>
    </Link>
  );
}

/** `file`: the English title, for the CSV file name. The "Days late" column is a count, not ₹. */
function Card({ file, title, subtitle, csv, children }: { file: string; title: string; subtitle?: string; csv: () => (string | number)[][]; children: React.ReactNode }) {
  const { tr } = useI18n();
  const [table, setTable] = useState(false);
  const rows = csv();
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4">
      <header className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold" style={{ color: INK.primary }}>{title}</h2>
          {subtitle && <p className="text-xs" style={{ color: INK.secondary }}>{subtitle}</p>}
        </div>
        <div className="flex shrink-0 gap-1 text-xs">
          <button type="button" onClick={() => setTable(!table)} className="rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50">{table ? tr("Chart") : tr("Table")}</button>
          <button type="button" onClick={() => downloadFile(`${file.replace(/[^\w]+/g, "-").toLowerCase()}.csv`, toCsv(rows[0].map(String), rows.slice(1)), "text/csv")}
            className="rounded border border-neutral-200 px-2 py-1 hover:bg-neutral-50">CSV</button>
        </div>
      </header>
      {table ? (
        <table className="w-full text-sm">
          <thead><tr>{rows[0].map((h) => <th key={h} className="py-1 text-left text-xs uppercase text-neutral-500">{h}</th>)}</tr></thead>
          <tbody>{rows.slice(1).map((r, i) => <tr key={i} className="border-t border-neutral-100">{r.map((c, j) => <td key={j} className={`py-1 ${typeof c === "number" ? "tabular-nums" : ""}`}>{typeof c === "number" && j > 0 && rows[0][j] !== tr("Days late") ? formatRupees(c) : c}</td>)}</tr>)}</tbody>
        </table>
      ) : children}
    </section>
  );
}

const Dot = ({ dir }: { dir: DueDirection }) => <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: COLOR[dir] }} aria-hidden />;

/** Two thin bars per row (to receive / to pay) on one shared scale, value at each tip, hover for exact ₹. */
function PairedBars({ rows }: { rows: { key: string; label: string; receive: number; pay: number }[] }) {
  const { tr } = useI18n();
  const max = Math.max(1, ...rows.flatMap((r) => [r.receive, r.pay]));
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div>
      <ul className="mb-3 flex gap-4 text-xs" style={{ color: INK.secondary }}>
        {(["receive", "pay"] as const).map((d) => <li key={d} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR[d] }} aria-hidden />{tr(NAME[d])}</li>)}
      </ul>
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.key} className="relative grid grid-cols-[8.5rem_1fr] items-center gap-3 text-sm" onMouseEnter={() => setHover(r.key)} onMouseLeave={() => setHover(null)}>
            <span className="truncate" style={{ color: INK.primary }}>{r.label}</span>
            <span className="space-y-[2px]">
              {(["receive", "pay"] as const).map((d) => (
                <span key={d} className="flex h-3 items-center">
                  <span className="h-2.5 shrink-0 rounded-r-[4px]" style={{ width: `${r[d] > 0 ? Math.max(0.5, (r[d] / max) * 75) : 0}%`, background: COLOR[d] }} />
                  <span className="ml-1.5 whitespace-nowrap text-[11px] tabular-nums" style={{ color: r[d] ? INK.primary : INK.secondary }}>{r[d] ? inr(r[d]) : "—"}</span>
                </span>
              ))}
            </span>
            {hover === r.key && (
              <span role="tooltip" className="pointer-events-none absolute right-0 top-0 z-10 -translate-y-full rounded-md border border-black/10 bg-white px-3 py-1.5 text-xs shadow-lg">
                <b>{r.label}</b><br /><Dot dir="receive" />{tr("To receive {amount}", { amount: formatRupees(r.receive) })}<br /><Dot dir="pay" />{tr("To pay {amount}", { amount: formatRupees(r.pay) })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PartyTable({ direction, rows }: { direction: DueDirection; rows: PartyStanding[] }) {
  const { tr, locale } = useI18n();
  const file = direction === "receive" ? "Clients — who owes us" : "Vendors — whom we owe";
  const party = direction === "receive" ? tr("Client") : tr("Vendor");
  return (
    <Card file={file} title={direction === "receive" ? tr("Clients — who owes us") : tr("Vendors — whom we owe")} subtitle={tr("Most overdue first")}
      csv={() => [[party, tr("Open dues"), tr("Outstanding"), tr("Overdue"), tr("Days late")], ...rows.map((p) => [p.partyName, p.openDues, p.outstanding, p.overdue, p.maxDaysLate])]}>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-neutral-500">{tr("Nothing open.")}</p>
      ) : (
        <table className="w-full text-sm" data-testid={`dash-parties-${direction}`}>
          <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
            <tr><th className="py-1.5">{party}</th><th className="text-right">{tr("Outstanding")}</th><th className="text-right">{tr("Overdue")}</th><th className="pl-3">{tr("Status")}</th><th /></tr>
          </thead>
          <tbody>
            {rows.slice(0, 10).map((p) => (
              <tr key={p.partyId} className="border-t border-neutral-100">
                <td className="py-1.5"><Link href={`/payments?tab=${direction}&q=${encodeURIComponent(p.partyName)}`} className="font-medium hover:underline">{p.partyName}</Link><div className="text-xs text-neutral-500">{p.openDues === 1 ? tr("1 open due") : tr("{n} open dues", { n: p.openDues })}</div></td>
                <td className="text-right tabular-nums">{formatRupees(p.outstanding)}</td>
                <td className={`text-right tabular-nums ${p.overdue ? "font-semibold text-red-700" : "text-neutral-400"}`}>{p.overdue ? formatRupees(p.overdue) : "—"}</td>
                <td className="pl-3 text-xs">{p.maxDaysLate ? <span className="text-red-700">⚠ {tr("up to {n} days late", { n: p.maxDaysLate })}</span> : p.nextDueDate ? <span className="text-neutral-600">{tr("next due {date}", { date: formatDay(p.nextDueDate, locale) })}</span> : null}</td>
                <td className="text-right">
                  {direction === "receive" && p.overdue > 0 && (
                    <button type="button" title={tr("WhatsApp reminder")} className="rounded px-1.5 text-emerald-700 hover:bg-emerald-50"
                      onClick={() => whatsappText(tr("Namaskaram {name}, a gentle reminder: {amount} is overdue (up to {n} days). Kindly arrange the payment. Thank you.", { name: p.partyName, amount: formatRupees(p.overdue), n: p.maxDaysLate }), p.partyPhone ?? undefined)}>
                      {tr("Remind")}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
