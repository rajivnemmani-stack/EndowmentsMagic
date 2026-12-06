"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type ItemDTO, useMasters } from "@/modules/catalog/client";
import { addDays, emailText, errorText, formatDay, formatDayShort, formatNumber, isDay, itemNames, QueuedOffline, scoped, send, sentForApproval, todayIST, useI18n, useJson, whatsappText } from "@/modules/platform/client";
import { RequirePermission, useSession } from "@/modules/identity/client";
import type { SalesDayDTO, SalesDaySummaryDTO, SalesShortageDTO } from "../types";
import { ReadSalesSheet, importKey, type SalesImport } from "./ReadSalesSheet";

/** a product with the selling price in force on the day (price master) */
type PricedItem = ItemDTO & { salePrice: number | null };

/**
 * Daily sales: a tally sheet for one day. Every product is listed; type how many went out.
 * Saves by itself (also offline). "Close the day" takes the sold stock out of inventory.
 */
export function SalesScreen() {
  return (
    <RequirePermission permission="sales.view">
      <Sales />
    </RequirePermission>
  );
}

type Row = { qty: string; rate: string };
type Rows = Record<number, Row>;
type SaveState = "idle" | "saving" | "saved" | "offline" | "error";
const draftKey = (date: string) => scoped(`tp.sales.${date}`);
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const nice = (locale: string, d: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) =>
  new Date(`${d}T00:00:00`).toLocaleDateString(locale, opts);

const NO_DAYS: SalesDaySummaryDTO[] = [];
const NO_PRICES: Record<number, number> = {};

function Sales() {
  const { data } = useMasters();
  const router = useRouter();
  const sp = useSearchParams();
  const today = todayIST();
  const qd = sp.get("date");
  const date = qd && isDay(qd) && qd <= today ? qd : today;
  const go = (d: string) => router.replace(d === today ? "/sales" : `/sales?date=${d}`);

  const { data: got, reload: load } = useJson<{ day: SalesDayDTO; days: SalesDaySummaryDTO[]; prices?: Record<number, number> }>(`/api/sales?date=${date}`);
  // the sheet waits for its own day; the date strip and prices stay while the next day loads
  const day = got?.day.saleDate === date ? got.day : null;
  const days = got?.days ?? NO_DAYS;
  const { me } = useSession();
  const [reading, setReading] = useState(false);
  /** bumped to re-mount the sheet after a paper sheet was read into the open day */
  const [tick, setTick] = useState(0);
  /** price master: prices in force on this sale date */
  const prices = got?.prices ?? NO_PRICES;

  const products = useMemo(
    () =>
      (data?.items ?? [])
        .filter((i) => i.itemType === "finished_good" && (i.active || day?.lines.some((l) => l.itemId === i.id)))
        .map((i) => ({ ...i, salePrice: prices[i.id] ?? null })),
    [data, day, prices],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50 print:bg-white">
      <DateBar date={date} today={today} days={days} go={go} />
      {day && data ? (
        <Sheet key={`${date}-${day.status}-${day.id}-${tick}`} day={day} products={products} orgName={data.org.name} onChanged={load} onRead={() => setReading(true)} />
      ) : (
        <div className="flex-1 animate-pulse bg-white" />
      )}
      {reading && data && me && (
        <ReadSalesSheet
          date={date}
          entityId={me.entity.id}
          products={data.items.filter((i) => i.itemType === "finished_good")}
          onClose={() => setReading(false)}
          onApply={(d) => {
            setReading(false);
            if (d === date) {
              setTick((t) => t + 1);
              void load();
            } else go(d);
          }}
        />
      )}
    </div>
  );
}

function DateBar({ date, today, days, go }: { date: string; today: string; days: SalesDaySummaryDTO[]; go: (d: string) => void }) {
  const { tr, locale } = useI18n();
  const strip = Array.from({ length: 14 }, (_, i) => addDays(today, -13 + i));
  const byDay = new Map(days.map((d) => [d.saleDate, d]));
  return (
    <div className="border-b border-neutral-200 bg-white px-4 py-2 print:hidden">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => go(addDays(date, -1))} className="rounded-md border border-neutral-300 px-3 py-1.5 text-lg leading-none" aria-label={tr("Previous day")}>◀</button>
        <div className="min-w-[16rem] text-center">
          <div className="text-lg font-semibold" data-testid="sales-date">{nice(locale, date)}</div>
          {date === today && <div className="text-xs font-medium text-emerald-700">{tr("Today")}</div>}
        </div>
        <button type="button" disabled={date >= today} onClick={() => go(addDays(date, 1))} className="rounded-md border border-neutral-300 px-3 py-1.5 text-lg leading-none disabled:opacity-30" aria-label={tr("Next day")}>▶</button>
        {date !== today && <button type="button" onClick={() => go(today)} className="rounded-md bg-neutral-800 px-3 py-1.5 text-sm text-white">{tr("Go to today")}</button>}
        <label className="ml-auto flex items-center gap-2 text-sm text-neutral-600">
          {tr("Other date")}
          <input type="date" max={today} value={date} onChange={(e) => e.target.value && go(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" />
        </label>
      </div>
      <div className="mt-2 flex gap-1 overflow-x-auto pb-1" aria-label={tr("Last two weeks")}>
        {strip.map((d) => {
          const s = byDay.get(d);
          return (
            <button key={d} type="button" onClick={() => go(d)} title={s ? `${rupees(s.amount)} · ${s.status === "closed" ? tr("closed") : tr("not closed yet")}` : tr("nothing entered")}
              className={`flex w-16 shrink-0 flex-col items-center rounded-md border px-1 py-1 text-xs ${d === date ? "border-brand bg-orange-50" : "border-neutral-200 hover:bg-neutral-50"}`}>
              <span className="text-neutral-500">{nice(locale, d, { weekday: "short" })}</span>
              <span className="font-semibold">{formatDayShort(d, locale)}</span>
              <span className={s?.status === "closed" ? "text-emerald-700" : s ? "text-amber-700" : "text-neutral-300"}>{s?.status === "closed" ? tr("✓ closed") : s ? tr("● open") : "—"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Sheet({ day, products, orgName, onChanged, onRead }: { day: SalesDayDTO; products: PricedItem[]; orgName: string; onChanged: () => Promise<void>; onRead: () => void }) {
  const { lang, locale, tr, unitLabel } = useI18n();
  const { can, me } = useSession();
  const closed = day.status === "closed";
  const editable = !closed && can("sales.edit");
  const fromServer = useMemo(() => {
    const r: Rows = {};
    for (const l of day.lines) r[l.itemId] = { qty: String(l.qty), rate: l.rate === null ? "" : String(l.rate) };
    return r;
  }, [day.lines]);
  const [rows, setRows] = useState<Rows>(() => {
    if (closed || typeof window === "undefined") return fromServer;
    try {
      const raw = localStorage.getItem(draftKey(day.saleDate));
      return raw ? (JSON.parse(raw) as Rows) : fromServer; // unsent typing survives a power cut
    } catch {
      return fromServer;
    }
  });
  const [save, setSave] = useState<SaveState>("idle");
  const [q, setQ] = useState("");
  const [closing, setClosing] = useState<null | { shortages: SalesShortageDTO[] }>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** rows read from a paper sheet that a person should check (cleared when edited) */
  const [review, setReview] = useState<Set<number>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  });

  const rateOf = (it: PricedItem, r?: Row) => (r && r.rate !== "" ? Number(r.rate) : (it.salePrice ?? 0));
  const lines = products
    .map((it) => ({ it, r: rows[it.id] }))
    .filter(({ r }) => r && Number(r.qty) > 0)
    .map(({ it, r }) => ({ it, qty: Number(r!.qty), rate: rateOf(it, r) }));
  const total = lines.reduce((s, l) => s + l.qty * l.rate, 0);

  const flush = useCallback(async (): Promise<boolean> => {
    if (!dirty.current) return true;
    dirty.current = false;
    setSave("saving");
    const payload = {
      lines: products
        .filter((it) => Number(rowsRef.current[it.id]?.qty) > 0)
        .map((it) => {
          const r = rowsRef.current[it.id];
          return { itemId: it.id, qty: Number(r.qty), rate: r.rate !== "" ? Number(r.rate) : it.salePrice };
        }),
    };
    try {
      await send(`/api/sales/${day.saleDate}`, "PUT", payload, `Daily sales ${day.saleDate}`);
      localStorage.removeItem(draftKey(day.saleDate));
      setSave("saved");
      return true;
    } catch (e) {
      if (e instanceof QueuedOffline) {
        setSave("offline");
        return false;
      }
      setSave("error");
      setMsg({ ok: false, text: errorText(e) });
      return false;
    }
  }, [day.saleDate, products]);

  // a local draft from before a power cut: send it now
  useEffect(() => {
    if (editable && JSON.stringify(rows) !== JSON.stringify(fromServer)) {
      dirty.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- re-send a draft left by a power cut
      void flush();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    void flush();
  }, [flush]);

  // quantities read from a paper sheet (possibly days later) land here
  useEffect(() => {
    const key = importKey(day.saleDate);
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    sessionStorage.removeItem(key);
    const imp = JSON.parse(raw) as SalesImport;
    if (!editable) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off message for a pending import
      setMsg({ ok: false, text: closed ? tr("This day is closed — reopen it to put in the sheet's quantities.") : tr("Your role can't change sales.") });
      return;
    }
    const known = new Set(products.map((p) => p.id));
    const got = imp.rows.filter((r) => known.has(r.itemId));
    setRows((prev) => {
      const next = { ...prev };
      for (const r of got) next[r.itemId] = { qty: String(r.qty), rate: prev[r.itemId]?.rate ?? "" };
      localStorage.setItem(draftKey(day.saleDate), JSON.stringify(next));
      return next;
    });
    setReview(new Set(got.filter((r) => r.needsReview).map((r) => r.itemId)));
    const n = got.filter((r) => r.needsReview).length;
    setMsg({
      ok: true,
      text: `${tr(got.length === 1 ? "Put in {n} quantity from the paper sheet" : "Put in {n} quantities from the paper sheet", { n: got.length })}${imp.source === "ai_ocr" ? ` (${tr("read with AI")})` : ""}.${n ? ` ${tr("Please check the {n} marked ⚠ against the paper.", { n })}` : ""} ${tr("Close the day when it matches.")}`,
    });
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  function change(id: number, patch: Partial<Row>) {
    if (patch.qty !== undefined && review.has(id)) setReview((s) => new Set([...s].filter((x) => x !== id)));
    setRows((prev) => {
      const next = { ...prev, [id]: { qty: prev[id]?.qty ?? "", rate: prev[id]?.rate ?? "", ...patch } };
      localStorage.setItem(draftKey(day.saleDate), JSON.stringify(next));
      return next;
    });
    dirty.current = true;
    setSave("idle");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 800);
  }

  async function startClose() {
    setMsg(null);
    if (!(await flush())) return setMsg({ ok: false, text: tr("Can't close while offline — the sales are saved on this computer. Try again when the internet is back.") });
    const r = await fetch(`/api/sales/${day.saleDate}/check`);
    const { shortages } = await r.json();
    setClosing({ shortages });
  }
  async function confirmClose() {
    try {
      await send(`/api/sales/${day.saleDate}/close`, "POST", {}, `Close day ${day.saleDate}`);
      setClosing(null);
      await onChanged();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof QueuedOffline ? tr("No internet — the day will be closed automatically when the connection is back.") : tr(errorText(e)) });
      setClosing(null);
    }
  }
  async function reopen() {
    const reason = window.prompt(tr("Reopen this closed day? The stock it took out goes back into inventory until it is closed again.\n\nWhat needs correcting? (needed for approval)"));
    if (!reason?.trim()) return;
    try {
      await send(`/api/sales/${day.saleDate}/reopen`, "POST", { reason }, `Reopen day ${day.saleDate}`);
      await onChanged();
    } catch (e) {
      setMsg({ ok: !!sentForApproval(e), text: tr(errorText(e)) });
    }
  }

  const summary = () =>
    [
      `*${orgName}*`,
      `${tr("Sales — {date}", { date: formatDay(day.saleDate, locale) })}${closed ? "" : ` (${tr("not closed yet")})`}`,
      "",
      ...lines.map((l) => `• ${itemNames(l.it, lang).primary}: ${formatNumber(l.qty, 3)} ${unitLabel(l.it.unit)}${l.rate ? ` × ₹${l.rate} = ${rupees(l.qty * l.rate)}` : ""}`),
      "",
      `*${tr("Total: {amount}", { amount: rupees(total) })}*`,
      me ? `— ${me.displayName}` : "",
    ].join("\n");

  const shown = products.filter((p) => !q || `${p.name} ${p.nameLocal ?? ""} ${p.code ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={`flex flex-wrap items-center gap-3 border-b px-4 py-2 text-sm print:hidden ${closed ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-neutral-200 bg-white"}`}>
        {closed ? (
          <span data-testid="sales-status">{tr("✓ Day closed")}{day.closedBy ? ` ${tr("by {name}", { name: day.closedBy })}` : ""}{day.closedAt ? ` ${tr("at {time}", { time: new Date(day.closedAt).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) })}` : ""} — {tr("sold stock has been taken out of inventory.")}</span>
        ) : (
          <span data-testid="sales-status" className="text-neutral-700">
            {tr("Type how many of each item went out today. It saves by itself.")}
            <SaveBadge state={save} />
          </span>
        )}
        {!closed && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Find item…")} className="ml-auto w-48 rounded border border-neutral-300 px-2 py-1" />}
        {editable && (
          <button type="button" onClick={onRead} data-testid="read-sales-sheet" className="rounded border border-brand px-3 py-1 font-medium text-brand hover:bg-orange-50">
            {tr("📷 Read paper sheet")}
          </button>
        )}
        <Link href={`/sales/form?date=${day.saleDate}&days=1`} className={`rounded border border-neutral-300 px-3 py-1 text-neutral-700 hover:bg-neutral-50 ${closed ? "ml-auto" : ""}`}>{tr("🖨 Print sheets")}</Link>
        {day.hasImage && (
          <a href={`/api/sales/${day.saleDate}/image`} target="_blank" rel="noreferrer" className="text-xs text-brand underline">{tr("View paper sheet")}</a>
        )}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mx-4 mt-3 rounded px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{tr(msg.text)}</p>}

      <div className="min-h-0 flex-1 overflow-auto print:overflow-visible">
        <h1 className="hidden px-4 pt-4 text-xl font-semibold print:block">{orgName} — {tr("Sales on {date}", { date: nice(locale, day.saleDate) })}</h1>
        <table className="w-full border-separate border-spacing-0 bg-white text-base" data-testid="sales-table">
          <thead className="sticky top-0 z-10 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              <th className="border-b border-neutral-200 px-4 py-2">{tr("Item")}</th>
              <th className="w-48 border-b border-neutral-200 px-4 py-2 text-right">{tr("Quantity sold")}</th>
              <th className="w-36 border-b border-neutral-200 px-4 py-2 text-right">{tr("Rate (₹)")}</th>
              <th className="w-40 border-b border-neutral-200 px-4 py-2 text-right">{tr("Amount")}</th>
            </tr>
          </thead>
          <tbody>
            {(closed ? lines.map((l) => l.it) : shown).map((it) => {
              const r = rows[it.id];
              const qty = Number(r?.qty) || 0;
              const rate = rateOf(it, r);
              const n = itemNames(it, lang);
              return (
                <tr key={it.id} className={`${review.has(it.id) ? "bg-amber-100" : qty > 0 ? "bg-orange-50/40" : ""} print:bg-transparent`} data-testid={`sales-row-${it.name}`}>
                  <td className="border-b border-neutral-100 px-4 py-2">
                    {review.has(it.id) && <span title={tr("Read from the photo — check against the paper")} className="mr-1 text-amber-700">⚠</span>}
                    <span className="font-medium">{n.primary}</span>
                    {n.secondary && <span className="ml-2 text-sm text-neutral-500">{n.secondary}</span>}
                  </td>
                  <td className="border-b border-neutral-100 px-4 py-1.5 text-right">
                    {editable ? (
                      <span className="inline-flex items-center gap-2">
                        <input value={r?.qty ?? ""} inputMode="decimal" aria-label={tr("Quantity of {name}", { name: n.primary })} placeholder="0"
                          onChange={(e) => change(it.id, { qty: e.target.value.replace(it.allowDecimal ? /[^0-9.]/g : /[^0-9]/g, "") })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp") {
                              e.preventDefault();
                              const all = [...document.querySelectorAll<HTMLInputElement>("[data-qty]")];
                              all[all.indexOf(e.currentTarget) + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
                            }
                          }}
                          data-qty
                          className="tabular w-28 rounded-md border border-neutral-300 px-3 py-1.5 text-right text-lg focus:border-brand focus:outline-none focus:ring-2 focus:ring-orange-100" />
                        <span className="w-8 text-left text-sm text-neutral-500">{unitLabel(it.unit)}</span>
                      </span>
                    ) : (
                      <span className="tabular">{formatNumber(qty, 3)} <span className="text-sm text-neutral-500">{unitLabel(it.unit)}</span></span>
                    )}
                  </td>
                  <td className="border-b border-neutral-100 px-4 py-1.5 text-right">
                    {editable ? (
                      <input value={r?.rate ?? ""} inputMode="decimal" aria-label={tr("Rate of {name}", { name: n.primary })} placeholder={it.salePrice != null ? String(it.salePrice) : "—"}
                        onChange={(e) => change(it.id, { rate: e.target.value.replace(/[^0-9.]/g, "") })}
                        className="tabular w-24 rounded border border-transparent px-2 py-1 text-right text-sm text-neutral-600 hover:border-neutral-300 focus:border-brand focus:outline-none" />
                    ) : (
                      <span className="tabular text-sm text-neutral-600">{rate ? rate : "—"}</span>
                    )}
                  </td>
                  <td className="tabular border-b border-neutral-100 px-4 py-2 text-right font-medium">{qty && rate ? rupees(qty * rate) : ""}</td>
                </tr>
              );
            })}
            {closed && lines.length === 0 && <tr><td colSpan={4} className="py-8 text-center text-neutral-500">{tr("Nothing was sold.")}</td></tr>}
          </tbody>
        </table>
        {!closed && products.some((p) => p.salePrice == null) && (
          <p className="px-4 py-3 text-xs text-neutral-500 print:hidden">{tr("Tip: set each product's selling price in Masters → Prices, and the rate fills itself.")}</p>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-3 border-t border-neutral-200 bg-white px-4 py-3 print:border-0">
        <div>
          <div className="text-xs uppercase tracking-wide text-neutral-500">{tr(lines.length === 1 ? "{n} item sold" : "{n} items sold", { n: lines.length })}</div>
          <div className="tabular text-2xl font-bold" data-testid="sales-total">{rupees(total)}</div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 print:hidden">
          {lines.length > 0 && (
            <>
              <button type="button" onClick={() => whatsappText(summary())} className="rounded-md bg-[#25D366] px-4 py-2 font-semibold text-white" data-testid="sales-whatsapp">{tr("WhatsApp")}</button>
              <button type="button" onClick={() => emailText(tr("Sales {date}", { date: day.saleDate }), summary())} className="rounded-md border border-neutral-300 px-3 py-2">{tr("Email")}</button>
              <button type="button" onClick={() => window.print()} className="rounded-md border border-neutral-300 px-3 py-2">{tr("Print")}</button>
            </>
          )}
          {!closed && can("sales.close") && (
            <button type="button" disabled={lines.length === 0} onClick={() => void startClose()} className="rounded-md bg-brand px-5 py-2 text-base font-semibold text-white disabled:opacity-40" data-testid="sales-close">
              {tr("✓ Close the day")}
            </button>
          )}
          {closed && can("sales.reopen") && (
            <button type="button" onClick={() => void reopen()} className="rounded-md border border-neutral-300 px-3 py-2 text-sm" data-testid="sales-reopen">{tr("Reopen day")}</button>
          )}
        </div>
      </footer>

      {closing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6" onMouseDown={(e) => e.target === e.currentTarget && setClosing(null)}>
          <div role="dialog" aria-modal aria-label={tr("Close the day")} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl">
            {closing.shortages.length ? (
              <>
                <h2 className="mb-2 text-lg font-semibold">{tr("Not enough stock recorded")}</h2>
                <p className="mb-3 text-sm text-neutral-700">{tr("The app has less in stock than was sold. Usually this means today's production hasn't been entered yet.")}</p>
                <ul className="mb-4 space-y-1 text-sm" data-testid="sales-shortages">
                  {closing.shortages.map((s) => {
                    const it = products.find((p) => p.id === s.itemId);
                    return (
                      <li key={s.itemId} className="flex justify-between rounded bg-red-50 px-3 py-1.5">
                        <span className="font-medium">{it ? itemNames(it, lang).primary : s.itemId}</span>
                        <span className="tabular">{tr("sold {sold} · in stock {stock}", { sold: formatNumber(s.sold, 3), stock: formatNumber(s.available, 3) })}</span>
                      </li>
                    );
                  })}
                </ul>
                <div className="flex gap-2">
                  {can("inventory.move") && <Link href="/inventory" className="rounded-md bg-brand px-4 py-2 font-semibold text-white">{tr("Record production →")}</Link>}
                  <button type="button" onClick={() => setClosing(null)} className="rounded-md border border-neutral-300 px-4 py-2">{tr("Back")}</button>
                </div>
                <p className="mt-3 text-xs text-neutral-500">{tr("Your sales entries are saved. Come back and close the day after recording production.")}</p>
              </>
            ) : (
              <>
                <h2 className="mb-2 text-lg font-semibold">{tr("Close {date}?", { date: nice(locale, day.saleDate, { day: "numeric", month: "long" }) })}</h2>
                <p className="mb-1 text-sm text-neutral-700">{tr("{n} items, total", { n: lines.length })} <b>{rupees(total)}</b>.</p>
                <p className="mb-4 text-sm text-neutral-700">{tr("The sold quantities will be taken out of stock (oldest first). You can reopen later if something was wrong.")}</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void confirmClose()} className="rounded-md bg-brand px-5 py-2 font-semibold text-white" data-testid="sales-close-confirm">{tr("Yes, close the day")}</button>
                  <button type="button" onClick={() => setClosing(null)} className="rounded-md border border-neutral-300 px-4 py-2">{tr("Not yet")}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SaveBadge({ state }: { state: SaveState }) {
  const { tr } = useI18n();
  const map: Record<SaveState, [string, string] | null> = {
    idle: null,
    saving: ["Saving…", "text-neutral-500"],
    saved: ["✓ Saved", "text-emerald-700"],
    offline: ["📶 Saved on this computer — will send when online", "text-amber-700"],
    error: ["Not saved", "text-red-700"],
  };
  const m = map[state];
  return m ? <span className={`ml-3 font-medium ${m[1]}`} data-testid="sales-save">{tr(m[0])}</span> : null;
}
