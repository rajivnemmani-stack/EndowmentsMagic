"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type ItemDTO, type ItemType, type Masters, useMasters } from "@/modules/catalog/client";
import { errorText, formatDay, formatDayShort, formatNumber, itemNames, msg as lit, QueuedOffline, send, sentForApproval, todayIST, useDraft, useI18n, useJson } from "@/modules/platform/client";
import { daysLeft } from "../inventory-math";
import Link from "next/link";
import { RequirePermission, useBusiness, useSession } from "@/modules/identity/client";
import type { LotDTO, MoveDTO, ProductionPlanDTO, StockRowDTO } from "../types";

type Tab = ItemType | "expired" | "history";
const TABS: { key: Tab; label: string }[] = [
  { key: "finished_good", label: lit("Finished Goods") },
  { key: "raw_material", label: lit("Raw Materials") },
  { key: "packing_material", label: lit("Packing Materials") },
  { key: "expired", label: lit("Expired") },
  { key: "history", label: lit("History") },
];
const MOVE_LABEL: Record<string, string> = {
  receipt: lit("Received"),
  production: lit("Produced"),
  consumption: lit("Used in production"),
  issue: lit("Issued / sold"),
  adjustment: lit("Count correction"),
  expiry_writeoff: lit("Expired — written off"),
};

export function InventoryScreen() {
  return (
    <RequirePermission permission="inventory.view">
      <Inventory />
    </RequirePermission>
  );
}

type Dialog = { kind: "receive" | "produce" | "issue" | "opening"; itemType: ItemType; itemId?: number } | null;

/** Fills a sentence that has one non-text part (a bold word): the part goes where the slot is. */
const SLOT = "\u0001";
const around = (text: string): [string, string] => {
  const [a, b = ""] = text.split(SLOT);
  return [a, b];
};

function Inventory() {
  const { tr } = useI18n();
  const { data } = useMasters();
  const { can } = useSession();
  // a trader holds only the products he sells: no materials, and stock comes in by buying it
  const { trade, w } = useBusiness();
  const tabs = trade ? TABS.filter((t) => t.key !== "raw_material" && t.key !== "packing_material") : TABS;
  const [tab, setTab] = useState<Tab>("finished_good");
  const [stock, setStock] = useState<Record<string, StockRowDTO[]>>({});
  const [expired, setExpired] = useState<LotDTO[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lotsFor, setLotsFor] = useState<number | null>(null);
  /** stock by product, or every batch with its expiry */
  const [view, setView] = useState<"product" | "batch">("product");
  const [version, setVersion] = useState(0);

  const [loadFailed, setLoadFailed] = useState(false);
  const refresh = useCallback(async () => {
    const types: ItemType[] = ["finished_good", "raw_material", "packing_material"];
    const json = async (url: string) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    };
    try {
      const [a, b, c, e] = await Promise.all([...types.map((t) => json(`/api/inventory/stock?type=${t}`)), json("/api/inventory/lots?expired=1")]);
      setStock({ finished_good: a.stock ?? [], raw_material: b.stock ?? [], packing_material: c.stock ?? [] });
      setExpired(e.lots ?? []);
      setLoadFailed(false);
      setVersion((v) => v + 1);
    } catch {
      // offline or the server failed: say so, with a way to try again, never an endless shimmer
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(id);
  }, [toast]);

  const done = async (text: string) => {
    setDialog(null);
    setToast(text);
    await refresh();
  };

  // a trader whose goods don't expire: no expiry columns, batches or Expired tab, just how much and its worth
  const plain = trade && !!data && version > 0 && expired.length === 0
    && !data.items.some((i) => i.itemType === "finished_good" && i.shelfLifeDays !== null)
    && !(stock.finished_good ?? []).some((r) => r.nextExpiry !== null);
  const loaded = !!data && version > 0;
  // a trader never sees the Expired tab flash up before the stock has loaded
  const shownTabs = plain || (trade && !loaded) ? tabs.filter((t) => t.key !== "expired") : tabs;
  // the last expired lot written off: the Expired tab goes, so go back to the stock
  if (plain && tab === "expired") setTab("finished_good");
  const isItemTab = tab !== "expired" && tab !== "history";
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50">
      <div className="flex flex-wrap items-end gap-1 border-b border-neutral-200 bg-white px-4 pt-2" role="tablist">
        {shownTabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} data-testid={`inv-tab-${t.key}`}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${tab === t.key ? "border-neutral-200 border-b-white bg-white font-semibold" : "border-transparent text-neutral-600"}`}>
            {t.key === "finished_good" ? w("stockProductsTab") : tr(t.label)}
            {t.key === "expired" && expired.length > 0 && <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-xs text-white">{expired.length}</span>}
          </button>
        ))}
        {isItemTab && can("inventory.move") && (
          <div className="mb-1.5 ml-auto flex gap-2">
            {tab === "finished_good" && trade ? (
              // bought stock goes through Purchases, so its cost is kept for profit (the owner's part: staff stay out of money)
              can("purchases.receive") && <Link href="/purchases?tab=receipts" className="rounded bg-brand px-4 py-2 text-sm font-semibold text-white" data-testid="btn-bought">
                ＋ {tr("Stock bought")}
              </Link>
            ) : tab === "finished_good" ? (
              <button type="button" onClick={() => setDialog({ kind: "produce", itemType: tab })} className="rounded bg-brand px-4 py-2 text-sm font-semibold text-white" data-testid="btn-produce">
                🍳 {tr("Record production")}
              </button>
            ) : (
              <button type="button" onClick={() => setDialog({ kind: "receive", itemType: tab })} className="rounded bg-brand px-4 py-2 text-sm font-semibold text-white" data-testid="btn-receive">
                ＋ {tr("Stock received")}
              </button>
            )}
            <button type="button" onClick={() => setDialog({ kind: "issue", itemType: tab })} className="rounded border border-neutral-300 bg-white px-4 py-2 text-sm font-semibold" data-testid="btn-issue">
              − {trade ? tr("Damaged / given free") : tab === "finished_good" ? tr("Sold / given out") : tr("Issue / use")}
            </button>
            {tab === "finished_good" && (!trade || can("accounts.post")) && (
              <button type="button" onClick={() => setDialog({ kind: trade ? "opening" : "receive", itemType: tab })} className="rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-600" title={tr("Stock that already existed when you started using the app")} data-testid="btn-opening">
                {tr("Opening stock")}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {loaded && isItemTab && !plain && (
          <div className="flex items-center gap-1 border-b border-neutral-200 bg-white px-4 py-1.5 text-sm" role="radiogroup" aria-label={tr("View")}>
            {(["product", "batch"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} data-testid={`inv-view-${v}`}
                className={`rounded-full px-3 py-0.5 ${view === v ? "bg-neutral-800 text-white" : "text-neutral-600 hover:bg-neutral-100"}`}>
                {v === "product" ? tr("By product") : tr("By batch & expiry")}
              </button>
            ))}
          </div>
        )}
        {!loaded && isItemTab && loadFailed ? (
          <div role="alert" className="m-4 flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {tr("Couldn't load the stock. Check the connection and try again.")}
            <button type="button" onClick={() => void refresh()} className="rounded border border-red-300 bg-white px-3 py-1 font-semibold">{tr("Try again")}</button>
          </div>
        ) : !data || (!loaded && isItemTab) ? (
          <div className="space-y-2 p-4" aria-busy>{[0, 1, 2].map((i) => <div key={i} className="h-9 animate-pulse rounded bg-white" />)}</div>
        ) : isItemTab && plain ? (
          <PlainStockTable rows={stock[tab] ?? []} data={data} itemType={tab} onOpen={setLotsFor} />
        ) : isItemTab && view === "batch" ? (
          <BatchTable key={`${tab}-${version}`} data={data} itemType={tab} onOpen={setLotsFor} />
        ) : isItemTab ? (
          <StockTable rows={stock[tab] ?? []} data={data} itemType={tab} onOpen={setLotsFor} />
        ) : tab === "expired" ? (
          <ExpiredTab lots={expired} data={data} onDone={done} />
        ) : (
          <HistoryTab data={data} />
        )}
      </div>

      {toast && (
        <div role="status" className="fixed bottom-14 left-1/2 z-50 -translate-x-1/2 rounded-md bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg">{toast}</div>
      )}
      {data && dialog?.kind === "receive" && <ReceiveDialog data={data} itemType={dialog.itemType} onClose={() => setDialog(null)} onDone={done} />}
      {data && dialog?.kind === "opening" && <OpeningStockDialog data={data} stock={stock.finished_good ?? []} onClose={() => setDialog(null)} onDone={done} />}
      {data && dialog?.kind === "produce" && <ProduceDialog data={data} onClose={() => setDialog(null)} onDone={done} />}
      {data && dialog?.kind === "issue" && <IssueDialog data={data} itemType={dialog.itemType} stock={stock[dialog.itemType] ?? []} onClose={() => setDialog(null)} onDone={done} />}
      {data && lotsFor !== null && <LotsDrawer itemId={lotsFor} data={data} onClose={() => setLotsFor(null)} onChanged={refresh} />}
    </div>
  );
}

/** Every batch (lot) in stock, earliest expiry first: what to sell / use first. */
function BatchTable({ data, itemType, onOpen }: { data: Masters; itemType: ItemType; onOpen: (id: number) => void }) {
  const { lang, tr, locale, unitLabel } = useI18n();
  const lots = useJson<{ lots: LotDTO[] }>(`/api/inventory/lots?type=${itemType}`).data?.lots ?? null;
  const [q, setQ] = useState("");
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const store = new Map(data.storages.map((st) => [st.id, tr(itemNames(st, lang).primary)]));
  const today = todayIST();
  const th = "border-b border-neutral-200 px-4 py-2 text-left";
  const td = "border-b border-neutral-100 px-4 py-2";
  if (!lots) return <div className="h-40 animate-pulse bg-white" />;
  const shown = lots.filter((l) => {
    const it = byId.get(l.itemId);
    return !q || `${it?.name} ${it?.nameLocal ?? ""} ${l.lotNo}`.toLowerCase().includes(q.toLowerCase());
  });
  return (
    <div className="bg-white">
      <div className="flex items-center gap-3 px-4 py-2 text-sm text-neutral-600">
        <span>{lots.length === 1 ? tr("1 batch in stock. Sales and production always take the earliest expiry first.") : tr("{n} batches in stock. Sales and production always take the earliest expiry first.", { n: lots.length })}</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Find item or batch…")} className="ml-auto w-56 rounded border border-neutral-300 px-2 py-1" />
      </div>
      <table className="w-full border-separate border-spacing-0 text-sm" data-testid="batch-table">
        <thead className="sticky top-0 bg-neutral-100 text-xs uppercase tracking-wide text-neutral-600">
          <tr>
            <th className={th}>{tr("Item")}</th>
            <th className={th}>{tr("Batch no.")}</th>
            <th className={th}>{itemType === "finished_good" ? tr("Made on") : tr("Received on")}</th>
            <th className={th}>{tr("Best before")}</th>
            <th className={th}>{tr("Status")}</th>
            <th className={`${th} text-right`}>{tr("Qty left")}</th>
            <th className={th}>{tr("Stored at")}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((l) => {
            const it = byId.get(l.itemId);
            const left = daysLeft(l.expiryDate, today);
            const badge =
              left === null ? <span className="text-neutral-400">{tr("no expiry")}</span>
              : left < 0 ? <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">{tr("Expired {n} d ago", { n: -left })}</span>
              : left === 0 ? <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">{tr("Expires today")}</span>
              : left <= 2 ? <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">{left === 1 ? tr("Tomorrow") : tr("{n} days left", { n: left })}</span>
              : <span className="rounded bg-emerald-50 px-2 py-0.5 text-emerald-800">{tr("{n} days left", { n: left })}</span>;
            return (
              <tr key={l.lotId} onClick={() => onOpen(l.itemId)} className={`cursor-pointer hover:bg-neutral-50 ${left !== null && left < 0 ? "bg-red-50/50" : ""}`} data-testid={`batch-${l.lotNo}`}>
                <td className={td}><span className="font-medium">{it ? itemNames(it, lang).primary : `#${l.itemId}`}</span></td>
                <td className={`${td} font-mono text-xs`}>{l.lotNo}</td>
                <td className={td}>{formatDay(l.receivedOn, locale)}</td>
                <td className={td}>{l.expiryDate ? formatDay(l.expiryDate, locale) : "—"}</td>
                <td className={td}>{badge}</td>
                <td className={`${td} tabular text-right font-semibold`}>{formatNumber(l.balance, 3)} <span className="text-xs font-normal text-neutral-500">{it ? unitLabel(it.unit) : ""}</span></td>
                <td className={`${td} text-neutral-600`}>{l.storageId ? store.get(l.storageId) : "—"}</td>
              </tr>
            );
          })}
          {shown.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-neutral-500">{tr("No batches in stock.")}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const rs = (n: number) => {
  const v = Math.round(n * 100) / 100;
  return `${v < 0 ? "-" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
};

/** A trader's stock: each product, how much he has, and what it cost him (owner only). */
function PlainStockTable({ rows, data, itemType, onOpen }: { rows: StockRowDTO[]; data: Masters; itemType: ItemType; onOpen: (id: number) => void }) {
  const { lang, tr, unitLabel } = useI18n();
  const canBuy = useSession().can("purchases.receive");
  const items = data.items.filter((i) => i.itemType === itemType && (i.active || rows.find((r) => r.itemId === i.id && r.onHand)));
  const byId = new Map(rows.map((r) => [r.itemId, r]));
  const showValue = rows.some((r) => r.value !== null);
  const total = rows.reduce((t, r) => t + (r.value ?? 0), 0);
  const th = "border-b border-neutral-200 px-4 py-2 text-left";
  const td = "border-b border-neutral-100 px-4 py-2.5";
  return (
    <table className="w-full border-separate border-spacing-0 bg-white text-sm" data-testid="stock-table">
      <thead className="sticky top-0 bg-neutral-100 text-xs uppercase tracking-wide text-neutral-600">
        <tr>
          <th className={th}>{tr("Product")}</th>
          <th className={`${th} text-right`}>{tr("In stock")}</th>
          {showValue && <th className={`${th} text-right`}>{tr("Worth (at cost)")}</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((it) => {
          const r = byId.get(it.id);
          return (
            <tr key={it.id} onClick={() => onOpen(it.id)} className="cursor-pointer hover:bg-neutral-50" data-testid={`stock-row-${it.name}`}>
              <td className={`${td} font-medium`}>
                {itemNames(it, lang).primary}
                {/* billed more than the app knew of: it shows below zero until what was bought is entered */}
                {r && r.onHand < 0 && <span className="block text-xs font-normal text-red-700" data-testid="stock-short">{canBuy ? tr("Sold more than was entered. Add what you bought.") : tr("Sold more than was entered. Tell the owner what came in.")}</span>}
              </td>
              <td className={`${td} tabular whitespace-nowrap text-right font-semibold ${r && r.onHand < 0 ? "text-red-700" : ""}`} data-testid="on-hand">
                {r?.onHand ? formatNumber(r.onHand, 3) : <span className="font-normal text-neutral-400">0</span>} <span className="text-xs font-normal text-neutral-500">{unitLabel(it.unit)}</span>
              </td>
              {showValue && <td className={`${td} tabular whitespace-nowrap text-right ${r?.value && r.value < 0 ? "text-red-700" : "text-neutral-700"}`} data-testid="stock-value">{r?.value ? rs(r.value) : <span className="text-neutral-400">-</span>}</td>}
            </tr>
          );
        })}
      </tbody>
      {showValue && items.length > 1 && (
        <tfoot>
          <tr>
            <td className="px-4 py-2.5 font-semibold" colSpan={2}>{tr("All stock")}</td>
            <td className="tabular whitespace-nowrap px-4 py-2.5 text-right font-semibold" data-testid="stock-total">{rs(total)}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function StockTable({ rows, data, itemType, onOpen }: { rows: StockRowDTO[]; data: Masters; itemType: ItemType; onOpen: (id: number) => void }) {
  const { lang, tr, locale, unitLabel } = useI18n();
  const items = data.items.filter((i) => i.itemType === itemType && (i.active || rows.find((r) => r.itemId === i.id && (r.onHand || r.expired))));
  const byId = new Map(rows.map((r) => [r.itemId, r]));
  const today = todayIST();
  const th = "border-b border-neutral-200 px-2 py-2 text-left sm:px-4";
  const td = "border-b border-neutral-100 px-2 py-2 sm:px-4";
  return (
    <table className="w-full border-separate border-spacing-0 bg-white text-sm" data-testid="stock-table">
      <thead className="sticky top-0 bg-neutral-100 text-xs uppercase tracking-wide text-neutral-600">
        <tr>
          <th className={th}>{tr("Item")}</th>
          <th className={`${th} text-right`}>{tr("In stock")}</th>
          <th className={`${th} text-right`}>{tr("Expiring soon")}</th>
          <th className={`${th} text-right`}>{tr("Expired")}</th>
          <th className={`${th} hidden md:table-cell`}>{tr("Next expiry")}</th>
          <th className={`${th} hidden w-20 text-right md:table-cell`}>{tr("Lots")}</th>
        </tr>
      </thead>
      <tbody>
        {items.map((it) => {
          const r = byId.get(it.id);
          const left = r?.nextExpiry ? daysLeft(r.nextExpiry, today) : null;
          return (
            <tr key={it.id} onClick={() => onOpen(it.id)} className="cursor-pointer hover:bg-neutral-50" data-testid={`stock-row-${it.name}`}>
              <td className={td}>
                <span className="font-medium">{itemNames(it, lang).primary}</span>
                {it.shelfLifeDays !== null && <span className="ml-2 text-xs text-neutral-400">{tr("lasts {n} d", { n: it.shelfLifeDays })}</span>}
              </td>
              <td className={`${td} tabular text-right font-semibold`} data-testid="on-hand">
                {r?.onHand ? formatNumber(r.onHand, 3) : <span className="font-normal text-neutral-400">0</span>} <span className="text-xs font-normal text-neutral-500">{unitLabel(it.unit)}</span>
              </td>
              <td className={`${td} tabular text-right`}>{r?.expiringSoon ? <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">{formatNumber(r.expiringSoon, 3)}</span> : ""}</td>
              <td className={`${td} tabular text-right`}>{r?.expired ? <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">{formatNumber(r.expired, 3)}</span> : ""}</td>
              <td className={`${td} hidden md:table-cell`}>
                {r?.nextExpiry ? (
                  <span className={left !== null && left <= 1 ? "text-amber-800" : "text-neutral-600"}>
                    {formatDayShort(r.nextExpiry, locale)}
                    <span className="ml-1 text-xs">({left === 0 ? tr("today") : left === 1 ? tr("tomorrow") : tr("in {n} days", { n: left ?? 0 })})</span>
                  </span>
                ) : (
                  <span className="text-neutral-400">—</span>
                )}
              </td>
              <td className={`${td} tabular hidden text-right text-neutral-500 md:table-cell`}>{r?.lotCount ?? 0}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ---------------- dialogs ----------------

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const { tr } = useI18n();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/40 p-2 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal aria-label={title} className={`mt-2 w-full sm:mt-8 ${wide ? "max-w-2xl" : "max-w-lg"} rounded-xl bg-white shadow-2xl`}>
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Close")} className="text-2xl leading-none text-neutral-400">×</button>
        </div>
        <div className="p-4 sm:p-5">{children}</div>
      </div>
    </div>
  );
}

const field = "w-full rounded-md border border-neutral-300 px-3 py-2 text-base focus:border-brand focus:outline-none focus:ring-2 focus:ring-orange-100";
const big = "rounded-md bg-brand px-5 py-2.5 text-base font-semibold text-white disabled:opacity-40";

function ItemSelect({ items, value, onChange, testid }: { items: ItemDTO[]; value: number; onChange: (id: number) => void; testid: string }) {
  const { lang, tr, unitLabel } = useI18n();
  return (
    <select value={value || ""} onChange={(e) => onChange(Number(e.target.value))} className={field} data-testid={testid} required>
      <option value="">{tr("Choose…")}</option>
      {items.map((i) => (
        <option key={i.id} value={i.id}>{itemNames(i, lang).primary} ({unitLabel(i.unit)})</option>
      ))}
    </select>
  );
}

/** Shared submit for every stock action: reliable send, offline-friendly message. */
async function submitAction(tr: (text: string) => string, url: string, body: unknown, label: string, onDone: (t: string) => Promise<void>, success: (r: { docNo: string; lotNo?: string }) => string) {
  try {
    const r = await send<{ docNo: string; lotNo?: string }>(url, "POST", body, label);
    await onDone(success(r));
    return null;
  } catch (e) {
    if (e instanceof QueuedOffline) {
      await onDone(tr("📶 No connection — saved on this computer. It will be recorded automatically when the internet is back."));
      return null;
    }
    // a shop's staff: the owner says OK first (the app-wide "sent for approval" note says so)
    if (sentForApproval(e)) {
      await onDone("");
      return null;
    }
    return tr(errorText(e));
  }
}

function ReceiveDialog({ data, itemType, onClose, onDone }: { data: Masters; itemType: ItemType; onClose: () => void; onDone: (t: string) => Promise<void> }) {
  const { tr, lang, unitLabel } = useI18n();
  const today = todayIST();
  const [f, setF, clear] = useDraft(`receive.${itemType}`, { itemId: 0, qty: "", receivedOn: today, expiryDate: "", lotNo: "", storageId: 0, note: "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const items = data.items.filter((i) => i.itemType === itemType && i.active);
  const it = items.find((i) => i.id === f.itemId);
  const autoExpiry = it?.shelfLifeDays != null ? addDaysLocal(f.receivedOn, it.shelfLifeDays) : "";
  const opening = itemType === "finished_good";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const error = await submitAction(
      tr,
      "/api/inventory/receive",
      { itemId: f.itemId, qty: Number(f.qty), receivedOn: f.receivedOn, expiryDate: f.expiryDate || null, lotNo: f.lotNo || null, storageId: f.storageId || null, note: f.note || null },
      `${opening ? "Opening stock" : "Received"} ${f.qty} ${it?.unit} ${it?.name}`,
      async (t) => { clear(); await onDone(t); },
      (r) => tr("✓ {qty} {unit} {name} added to stock (lot {lot}).", { qty: f.qty, unit: it ? unitLabel(it.unit) : "", name: it ? itemNames(it, lang).primary : "", lot: r.lotNo ?? "" }),
    );
    setErr(error);
    setBusy(false);
  }
  return (
    <Modal title={opening ? tr("Opening stock") : tr("Stock received")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" data-testid="receive-form">
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("What came in?")}</span>
          <ItemSelect items={items} value={f.itemId} onChange={(id) => setF({ ...f, itemId: id, storageId: items.find((i) => i.id === id)?.storageId ?? 0 })} testid="receive-item" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("How much?")}</span>
            <div className="flex items-center gap-2">
              <input required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className={`${field} tabular`} name="qty" />
              <span className="text-neutral-500">{it ? unitLabel(it.unit) : ""}</span>
            </div>
          </label>
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Date received")}</span>
            <input type="date" required max={today} value={f.receivedOn} onChange={(e) => setF({ ...f, receivedOn: e.target.value })} className={field} />
          </label>
        </div>
        <details className="rounded-md border border-neutral-200 px-3 py-2 text-sm" open={!!f.expiryDate || !!f.lotNo}>
          <summary className="cursor-pointer text-neutral-700">
            {(() => {
              const [a, b] = around(!f.expiryDate && autoExpiry ? tr("Expiry: {value} (from shelf life) · change / add lot number", { value: SLOT }) : tr("Expiry: {value} · change / add lot number", { value: SLOT }));
              return <>{a}<b>{f.expiryDate || autoExpiry || tr("doesn't expire")}</b>{b}</>;
            })()}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block"><span className="mb-1 block text-neutral-600">{tr("Expiry printed on the pack")}</span>
              <input type="date" min={f.receivedOn} value={f.expiryDate} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} className={field} />
            </label>
            <label className="block"><span className="mb-1 block text-neutral-600">{tr("Lot / batch no. (optional)")}</span>
              <input value={f.lotNo} onChange={(e) => setF({ ...f, lotNo: e.target.value })} className={field} placeholder={tr("auto")} />
            </label>
            <label className="col-span-2 block"><span className="mb-1 block text-neutral-600">{tr("Kept in")}</span>
              <select value={f.storageId || ""} onChange={(e) => setF({ ...f, storageId: Number(e.target.value) })} className={field}>
                <option value="">—</option>
                {data.storages.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{tr(itemNames(s, lang).primary)}</option>)}
              </select>
            </label>
          </div>
        </details>
        <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={field} placeholder={tr("Note (supplier, bill no.) — optional")} />
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy || !f.itemId || !(Number(f.qty) > 0)} className={big}>{tr("Add to stock")}</button>
      </form>
    </Modal>
  );
}

/**
 * A trader's opening stock: every product on one sheet, how much he had on a day and what one unit
 * cost him. Only the rows filled in are saved. The cost is what makes profit right later.
 */
function OpeningStockDialog({ data, stock, onClose, onDone }: { data: Masters; stock: StockRowDTO[]; onClose: () => void; onDone: (t: string) => Promise<void> }) {
  const { tr, lang, unitLabel, locale } = useI18n();
  const today = todayIST();
  const products = data.items.filter((i) => i.itemType === "finished_good" && i.active);
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState<Record<number, { qty: string; cost: string }>>(() =>
    Object.fromEntries(products.map((p) => [p.id, { qty: "", cost: p.purchasePrice != null ? String(p.purchasePrice) : "" }])),
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const row = (id: number) => rows[id] ?? { qty: "", cost: "" };
  const filled = products.filter((p) => Number(row(p.id).qty) > 0);
  const missingCost = filled.filter((p) => row(p.id).cost.trim() === "");
  const value = filled.reduce((s, p) => s + Number(row(p.id).qty) * Number(row(p.id).cost || 0), 0);
  const { data: past, reload: reloadPast } = useJson<{ entries: { docNo: string; date: string; products: string[]; value: number; undone: boolean; canUndo: boolean; filledShort: boolean }[] }>("/api/inventory/opening");
  async function undo(docNo: string, filledShort: boolean) {
    const ask = tr("Take back this opening stock? Use this only if it was entered by mistake.");
    // it covered sales made before it was entered: those show below zero again
    if (!window.confirm(filledShort ? `${ask} ${tr("It covered sales made before it was entered: those show as below zero again until stock comes in.")}` : ask)) return;
    setErr(null);
    try {
      await send(`/api/inventory/opening/${encodeURIComponent(docNo)}/undo`, "POST", {}, `Undo opening stock ${docNo}`);
      await reloadPast();
      await onDone(tr("Opening stock {doc} taken back.", { doc: docNo }));
    } catch (x) {
      setErr(tr(errorText(x)));
    }
  }
  const inStock = (id: number) => stock.find((r) => r.itemId === id)?.onHand ?? 0;
  const set = (id: number, k: "qty" | "cost", v: string) => {
    setErr(null); // the problem shown was about what is being corrected now
    setRows({ ...rows, [id]: { ...row(id), [k]: v.replace(/[^0-9.]/g, "") } });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!filled.length) return setErr(tr("Enter the stock of at least one product"));
    if (missingCost.length) return setErr(tr("Enter what one {unit} of {name} cost you", { unit: unitLabel(missingCost[0].unit), name: itemNames(missingCost[0], lang).primary }));
    setBusy(true);
    setErr(null);
    try {
      const r = await send<{ products: number; value: number }>(
        "/api/inventory/opening",
        "POST",
        { date, lines: filled.map((p) => ({ itemId: p.id, qty: Number(row(p.id).qty), unitCost: Number(row(p.id).cost) })) },
        `Opening stock of ${filled.length} products`,
      );
      const n = r?.products ?? filled.length;
      const amount = `₹${formatNumber(r?.value ?? value)}`;
      await onDone(n === 1 ? tr("✓ Opening stock added: 1 product, worth {amount} at cost.", { amount }) : tr("✓ Opening stock added: {n} products, worth {amount} at cost.", { n, amount }));
    } catch (x) {
      setErr(x instanceof QueuedOffline ? tr(x.message) : tr(errorText(x)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={tr("Opening stock")} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4" data-testid="opening-form">
        <p className="text-sm text-neutral-600">{tr("The stock you already had before using the app, and what one unit cost you. Bills on or after this date can sell it, and profit counts its cost. Leave a product empty to skip it.")}</p>
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Stock you had on")}</span>
          <input type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className={`${field} sm:w-56`} name="date" />
          <span className="mt-1 block text-xs text-neutral-500">{tr("To enter older bills, pick a day on or before the first of them.")}</span>
        </label>
        <div className="overflow-hidden rounded-lg border border-neutral-200">
          <div className="hidden grid-cols-[1fr_8rem_7rem] gap-2 bg-neutral-50 px-3 py-2 text-xs font-semibold text-neutral-600 sm:grid">
            <span>{tr("Product")}</span><span className="text-right">{tr("How much")}</span><span className="text-right">{tr("Cost of one (₹)")}</span>
          </div>
          <ul className="divide-y divide-neutral-100">
            {products.map((p) => (
              <li key={p.id} className="grid grid-cols-2 items-center gap-x-2 gap-y-1.5 px-3 py-2.5 sm:grid-cols-[1fr_8rem_7rem]" data-testid={`opening-row-${p.name}`}>
                <span className="col-span-2 min-w-0 sm:col-span-1">
                  <span className="block text-sm font-medium">{itemNames(p, lang).primary}</span>
                  <span className="block text-xs text-neutral-500">{tr("in stock now: {qty} {unit}", { qty: formatNumber(inStock(p.id)), unit: unitLabel(p.unit) })}</span>
                </span>
                <label className="flex items-center gap-1">
                  <span className="sr-only sm:hidden">{tr("How much")}</span>
                  <input inputMode="decimal" value={row(p.id).qty} onChange={(e) => set(p.id, "qty", e.target.value)} placeholder={tr("How much")} className="w-full min-w-0 rounded-md border border-neutral-300 px-2 py-1.5 text-right tabular-nums placeholder:text-xs sm:placeholder:text-transparent" aria-label={tr("How much {name}", { name: p.name })} name={`qty-${p.id}`} />
                  <span className="w-9 shrink-0 text-xs text-neutral-500">{unitLabel(p.unit)}</span>
                </label>
                <input inputMode="decimal" value={row(p.id).cost} onChange={(e) => set(p.id, "cost", e.target.value)} placeholder={tr("Cost of one (₹)")}
                  className={`w-full min-w-0 rounded-md border px-2 py-1.5 text-right tabular-nums placeholder:text-xs sm:placeholder:text-transparent ${Number(row(p.id).qty) > 0 && row(p.id).cost.trim() === "" ? "border-red-400" : "border-neutral-300"}`} aria-label={tr("Cost of one {name}", { name: p.name })} name={`cost-${p.id}`} />
              </li>
            ))}
          </ul>
        </div>
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy || !filled.length} className={big} data-testid="opening-save">
          {!filled.length ? tr("Add to stock") : missingCost.length ? (filled.length === 1 ? tr("Add stock of 1 product") : tr("Add stock of {n} products", { n: filled.length })) : filled.length === 1 ? tr("Add stock of 1 product (worth {amount})", { amount: `₹${formatNumber(value)}` }) : tr("Add stock of {n} products (worth {amount})", { n: filled.length, amount: `₹${formatNumber(value)}` })}
        </button>
        {!!past?.entries.length && (
          <section className="border-t border-neutral-200 pt-3">
            <h3 className="mb-1.5 text-sm font-semibold text-neutral-700">{tr("Entered before")}</h3>
            <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm" data-testid="opening-past">
              {past.entries.map((e) => (
                <li key={e.docNo} className={`flex items-center gap-3 px-3 py-2 ${e.undone ? "text-neutral-400 line-through" : ""}`}>
                  <span className="min-w-0 flex-1">
                    <span className="block">{formatDay(e.date, locale)}</span>
                    <span className="block truncate text-xs text-neutral-500" title={e.products.map((n) => tr(n)).join(", ")}>{e.products.map((n) => tr(n)).join(", ")}</span>
                  </span>
                  <span className="tabular-nums">₹{formatNumber(e.value)}</span>
                  {e.canUndo && <button type="button" onClick={() => void undo(e.docNo, e.filledShort)} className="text-xs text-neutral-500 underline hover:text-red-700" data-testid="opening-undo">{tr("Undo")}</button>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </form>
    </Modal>
  );
}

function addDaysLocal(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

function ProduceDialog({ data, onClose, onDone }: { data: Masters; onClose: () => void; onDone: (t: string) => Promise<void> }) {
  const { lang, tr, locale, unitLabel } = useI18n();
  const today = todayIST();
  const [f, setF, clear] = useDraft("produce", { itemId: 0, qty: "", date: today, lotNo: "", expiryDate: "" });
  const [plan, setPlan] = useState<ProductionPlanDTO | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const products = data.items.filter((i) => i.itemType === "finished_good" && i.active);
  const byId = useMemo(() => new Map(data.items.map((i) => [i.id, i])), [data.items]);
  const it = byId.get(f.itemId);
  const autoExpiry = it?.shelfLifeDays != null ? addDaysLocal(f.date, it.shelfLifeDays) : "";
  const needExpiry = !!it && !autoExpiry && !f.expiryDate;

  // live material check as they type
  useEffect(() => {
    if (!f.itemId || !(Number(f.qty) > 0)) return;
    const ctl = new AbortController();
    const id = setTimeout(async () => {
      const r = await fetch("/api/inventory/produce/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ itemId: f.itemId, qty: Number(f.qty), date: f.date }),
        signal: ctl.signal,
      }).catch(() => null);
      if (r?.ok) setPlan((await r.json()).plan);
    }, 300);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [f.itemId, f.qty, f.date]);
  const current = plan && plan.itemId === f.itemId && plan.qty === Number(f.qty) ? plan : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const error = await submitAction(
      tr,
      "/api/inventory/produce",
      { itemId: f.itemId, qty: Number(f.qty), date: f.date, lotNo: f.lotNo || null, expiryDate: f.expiryDate || null },
      `Produced ${f.qty} ${it?.unit} ${it?.name}`,
      async (t) => { clear(); await onDone(t); },
      (r) => {
        const v = { qty: f.qty, unit: it ? unitLabel(it.unit) : "", name: it ? itemNames(it, lang).primary : "", lot: r.lotNo ?? "", date: f.expiryDate || autoExpiry };
        return v.date ? tr("✓ {qty} {unit} {name} added as batch {lot} (best before {date}); materials taken out of stock.", v) : tr("✓ {qty} {unit} {name} added as batch {lot}; materials taken out of stock.", v);
      },
    );
    setErr(error);
    setBusy(false);
  }
  return (
    <Modal title={tr("Record production")} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4" data-testid="produce-form">
        <div className="grid grid-cols-3 gap-3">
          <label className="col-span-3 block text-sm sm:col-span-1"><span className="mb-1 block font-medium">{tr("What was made?")}</span>
            <ItemSelect items={products} value={f.itemId} onChange={(id) => setF({ ...f, itemId: id })} testid="produce-item" />
          </label>
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("How much?")}</span>
            <div className="flex items-center gap-2">
              <input required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className={`${field} tabular`} name="qty" />
              <span className="text-neutral-500">{it ? unitLabel(it.unit) : ""}</span>
            </div>
          </label>
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Date")}</span>
            <input type="date" required max={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={field} />
          </label>
        </div>
        {it && (
          <div className={`grid grid-cols-2 gap-3 rounded-md border px-3 py-2 text-sm ${needExpiry ? "border-amber-300 bg-amber-50" : "border-neutral-200"}`} data-testid="produce-batch">
            <label className="block"><span className="mb-1 block font-medium">{tr("Batch no.")}</span>
              <input value={f.lotNo} onChange={(e) => setF({ ...f, lotNo: e.target.value })} placeholder={tr("automatic")} className={field} />
            </label>
            <label className="block"><span className="mb-1 block font-medium">{tr("Best before (expiry)")}</span>
              <input type="date" min={f.date} value={f.expiryDate} required={!autoExpiry} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} className={field} data-testid="produce-expiry" />
              <span className="mt-1 block text-xs text-neutral-500">
                {f.expiryDate ? tr("Set by you") : autoExpiry ? tr("{date} — from shelf life ({n} days)", { date: formatDay(autoExpiry, locale), n: it.shelfLifeDays ?? 0 }) : tr("Required: this product has no shelf life set")}
              </span>
            </label>
          </div>
        )}
        {current && !current.bom && <p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">{tr("{name} has no recipe yet. Add one in Bill of Materials first, so the app knows what it uses.", { name: it ? itemNames(it, lang).primary : "" })}</p>}
        {current?.bom && (
          <div data-testid="produce-plan">
            <p className="mb-2 text-sm text-neutral-600">{tr("This will take out of stock (recipe v{v}):", { v: current.bom.version })}</p>
            <table className="w-full text-sm">
              <tbody>
                {current.lines.map((l) => {
                  const c = byId.get(l.componentId)!;
                  return (
                    <tr key={l.componentId} className={`border-b border-neutral-100 ${l.shortage ? "bg-red-50" : ""}`}>
                      <td className="py-1.5">{l.shortage ? "✗" : "✓"} {itemNames(c, lang).primary}</td>
                      <td className="tabular text-right">{formatNumber(l.required, 3)} {unitLabel(c.unit)}</td>
                      <td className="tabular w-48 text-right text-xs text-neutral-500">{l.shortage ? <span className="font-semibold text-red-700">{tr("short by {n}", { n: formatNumber(l.shortage, 3) })}</span> : tr("{n} in stock", { n: formatNumber(l.available, 3) })}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!current.ok && <p className="mt-2 text-sm text-red-700">{tr("Not enough stock for the items marked ✗. Record the stock received first, or make a smaller quantity.")}</p>}
          </div>
        )}
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy || !current?.ok || needExpiry} className={big} data-testid="produce-submit">{tr("Record production")}</button>
      </form>
    </Modal>
  );
}

function IssueDialog({ data, itemType, stock, onClose, onDone }: { data: Masters; itemType: ItemType; stock: StockRowDTO[]; onClose: () => void; onDone: (t: string) => Promise<void> }) {
  const { tr, lang, unitLabel } = useI18n();
  const today = todayIST();
  const { trade, ownerOks } = useBusiness();
  const { can } = useSession();
  // in a shop only the owner takes stock out straight away; anyone else's goes to the owner for an OK
  // (or, with the approvals module on, to the Approvals screen)
  const asks = trade && !can("users.manage");
  // a trader takes stock out only when it is damaged or given free; he sells through bills
  const [draft, setF, clear] = useDraft(`issue.${itemType}`, { itemId: 0, qty: "", date: today, note: itemType === "finished_good" && !trade ? "Sold at counter" : "" });
  // (a draft saved before a trader's own wording may still hold the temple's default)
  const f = trade && draft.note === "Sold at counter" ? { ...draft, note: "" } : draft;
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const items = data.items.filter((i) => i.itemType === itemType && (stock.find((s) => s.itemId === i.id)?.onHand ?? 0) > 0);
  const it = items.find((i) => i.id === f.itemId);
  const available = stock.find((s) => s.itemId === f.itemId)?.onHand ?? 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const error = await submitAction(
      tr,
      "/api/inventory/issue",
      { itemId: f.itemId, qty: Number(f.qty), date: f.date, note: f.note || null },
      `Issued ${f.qty} ${it?.unit} ${it?.name}`,
      async (t) => { clear(); await onDone(t); },
      () => tr(trade && it?.shelfLifeDays == null ? "✓ {qty} {unit} {name} taken out of stock." : "✓ {qty} {unit} {name} taken out of stock (oldest expiry first).", { qty: f.qty, unit: it ? unitLabel(it.unit) : "", name: it ? itemNames(it, lang).primary : "" }),
    );
    setErr(error);
    setBusy(false);
  }
  return (
    <Modal title={trade ? tr("Damaged / given free") : itemType === "finished_good" ? tr("Sold / given out") : tr("Issue / use")} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" data-testid="issue-form">
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Which item?")}</span>
          <ItemSelect items={items} value={f.itemId} onChange={(id) => setF({ ...f, itemId: id })} testid="issue-item" />
          {items.length === 0 && <span className="mt-1 block text-xs text-neutral-500">{tr("Nothing in stock yet.")}</span>}
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("How much?")}</span>
            <div className="flex items-center gap-2">
              <input required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className={`${field} tabular`} name="qty" />
              <span className="text-neutral-500">{it ? unitLabel(it.unit) : ""}</span>
            </div>
            {it && <span className={`mt-1 block text-xs ${Number(f.qty) > available ? "text-red-700" : "text-neutral-500"}`}>{tr("{n} usable in stock", { n: formatNumber(available, 3) })}</span>}
          </label>
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Date")}</span>
            <input type="date" required max={today} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={field} />
          </label>
        </div>
        <input value={f.note === "Sold at counter" ? tr(f.note) : f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={field} placeholder={trade ? tr("What happened, e.g. broken, given free (optional)") : tr("Reason / where it went (optional)")} />
        {asks && <p className="text-sm text-neutral-600">{ownerOks ? tr("The owner sees this on their Home and says OK before the stock changes.") : tr("It goes for approval; the stock changes once it is approved.")}</p>}
        {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <button type="submit" disabled={busy || !f.itemId || !(Number(f.qty) > 0) || Number(f.qty) > available} className={big}>{asks ? (ownerOks ? tr("Send to the owner") : tr("Send for approval")) : tr("Take out of stock")}</button>
      </form>
    </Modal>
  );
}

// ---------------- lots, expired, history ----------------

function LotsDrawer({ itemId, data, onClose, onChanged }: { itemId: number; data: Masters; onClose: () => void; onChanged: () => Promise<void> }) {
  const { lang, tr, unitLabel } = useI18n();
  const { can } = useSession();
  const { data: got, error: loadErr, reload: load } = useJson<{ lots: LotDTO[] }>(`/api/inventory/lots?itemId=${itemId}`);
  const lots = got?.lots ?? (loadErr ? [] : null);
  const [fix, setFix] = useState<{ lotId: number; counted: string; reason: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const it = data.items.find((i) => i.id === itemId)!;
  const store = new Map(data.storages.map((s) => [s.id, tr(itemNames(s, lang).primary)]));
  const today = todayIST();


  async function saveFix(lot: LotDTO) {
    if (!fix) return;
    const diff = Number(fix.counted) - lot.balance;
    if (!diff) return setFix(null);
    try {
      await send("/api/inventory/adjust", "POST", { lotId: lot.lotId, qty: diff, reason: fix.reason || "Physical count" }, `Count correction ${it.name} lot ${lot.lotNo}`);
      setFix(null);
      await load();
      await onChanged();
    } catch (e) {
      setErr(tr(errorText(e)));
    }
  }

  return (
    <Modal title={tr("{name} — lots", { name: itemNames(it, lang).primary })} onClose={onClose} wide>
      <p className="mb-3 text-sm text-neutral-600">{tr("Each delivery or production run is a lot with its own expiry. Stock is used oldest-expiry first.")}</p>
      {err && <p role="alert" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <table className="w-full text-sm" data-testid="lots-table">
        <thead className="text-left text-xs uppercase text-neutral-500">
          <tr><th className="py-1">{tr("Lot")}</th><th>{tr("Received")}</th><th>{tr("Expires")}</th><th>{tr("Kept in")}</th><th className="text-right">{tr("Qty")}</th><th /></tr>
        </thead>
        <tbody>
          {lots?.map((l) => {
            const left = daysLeft(l.expiryDate, today);
            return (
              <tr key={l.lotId} className="border-t border-neutral-100">
                <td className="py-1.5 font-mono text-xs">{l.lotNo}</td>
                <td>{l.receivedOn}</td>
                <td className={left !== null && left < 0 ? "font-semibold text-red-700" : ""}>{l.expiryDate ?? "—"}{left !== null && left < 0 && ` ${tr("(expired)")}`}</td>
                <td className="text-neutral-600">{l.storageId ? store.get(l.storageId) : "—"}</td>
                <td className="tabular text-right">
                  {fix?.lotId === l.lotId ? (
                    <input autoFocus value={fix.counted} onChange={(e) => setFix({ ...fix, counted: e.target.value.replace(/[^0-9.]/g, "") })} className="tabular w-24 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Counted quantity")} />
                  ) : (
                    <>{formatNumber(l.balance, 3)} {unitLabel(it.unit)}</>
                  )}
                </td>
                <td className="pl-2 text-right">
                  {can("inventory.adjust") && (fix?.lotId === l.lotId ? (
                    <span className="flex items-center gap-1">
                      <input value={fix.reason} onChange={(e) => setFix({ ...fix, reason: e.target.value })} placeholder={tr("reason")} className="w-28 rounded border border-neutral-300 px-2 py-1 text-xs" />
                      <button type="button" onClick={() => void saveFix(l)} className="rounded bg-brand px-2 py-1 text-xs text-white">{tr("Save")}</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setFix({ lotId: l.lotId, counted: String(l.balance), reason: "" })} className="text-xs text-brand hover:underline">{tr("Correct count")}</button>
                  ))}
                </td>
              </tr>
            );
          })}
          {lots?.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-neutral-500">{tr("No stock.")}</td></tr>}
        </tbody>
      </table>
    </Modal>
  );
}

function ExpiredTab({ lots, data, onDone }: { lots: LotDTO[]; data: Masters; onDone: (t: string) => Promise<void> }) {
  const { lang, tr, unitLabel } = useI18n();
  const { can } = useSession();
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [err, setErr] = useState<string | null>(null);
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const TYPE = { finished_good: lit("Finished good"), raw_material: lit("Raw material"), packing_material: lit("Packing") } as const;
  const today = todayIST();

  async function writeOff() {
    const ids = [...sel];
    if (!ids.length || !window.confirm(ids.length > 1 ? tr("Write off {n} expired lots? They will be removed from stock (the record is kept).", { n: ids.length }) : tr("Write off 1 expired lot? They will be removed from stock (the record is kept)."))) return;
    try {
      const r = await send<{ count: number }>("/api/inventory/writeoff", "POST", { lotIds: ids }, `Write off ${ids.length} expired lots`);
      setSel(new Set());
      await onDone(r.count > 1 ? tr("✓ {n} expired lots written off.", { n: r.count }) : tr("✓ 1 expired lot written off."));
    } catch (e) {
      setErr(tr(e instanceof QueuedOffline ? e.message : errorText(e)));
    }
  }

  if (!lots.length) return <p className="p-10 text-center text-neutral-500" data-testid="no-expired">{tr("Nothing has expired. 👍")}</p>;
  return (
    <div className="p-4">
      <div className="mb-3 flex items-center gap-3">
        {(() => {
          const [a, b] = around(tr("These lots are past their expiry date. They are {not} used for sales or production. Dispose of them and write them off.", { not: SLOT }));
          return <p className="text-sm text-neutral-700">{a}<b>{tr("not")}</b>{b}</p>;
        })()}
        {can("inventory.adjust") && (
          <button type="button" disabled={!sel.size} onClick={() => void writeOff()} className="ml-auto rounded bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" data-testid="btn-writeoff">
            {tr("Write off selected ({n})", { n: sel.size })}
          </button>
        )}
      </div>
      {err && <p role="alert" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <table className="w-full border-separate border-spacing-0 bg-white text-sm" data-testid="expired-table">
        <thead className="bg-neutral-100 text-left text-xs uppercase text-neutral-600">
          <tr>
            <th className="w-10 px-3 py-2">
              {can("inventory.adjust") && <input type="checkbox" aria-label={tr("Select all")} checked={sel.size === lots.length} onChange={(e) => setSel(e.target.checked ? new Set(lots.map((l) => l.lotId)) : new Set())} />}
            </th>
            <th className="px-3 py-2">{tr("Item")}</th><th className="px-3 py-2">{tr("Type")}</th><th className="px-3 py-2">{tr("Lot")}</th><th className="px-3 py-2">{tr("Expired on")}</th><th className="px-3 py-2 text-right">{tr("Qty")}</th>
          </tr>
        </thead>
        <tbody>
          {lots.map((l) => {
            const it = byId.get(l.itemId)!;
            return (
              <tr key={l.lotId} className="border-b border-neutral-100">
                <td className="px-3 py-1.5">
                  {can("inventory.adjust") && <input type="checkbox" aria-label={tr("Select {name} {lot}", { name: itemNames(it, lang).primary, lot: l.lotNo })} checked={sel.has(l.lotId)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(l.lotId); else n.delete(l.lotId); setSel(n); }} />}
                </td>
                <td className="px-3 py-1.5 font-medium">{itemNames(it, lang).primary}</td>
                <td className="px-3 py-1.5 text-neutral-600">{tr(TYPE[it.itemType])}</td>
                <td className="px-3 py-1.5 font-mono text-xs">{l.lotNo}</td>
                <td className="px-3 py-1.5 text-red-700">{l.expiryDate} <span className="text-xs">{tr("({n} days ago)", { n: -(daysLeft(l.expiryDate, today) ?? 0) })}</span></td>
                <td className="tabular px-3 py-1.5 text-right">{formatNumber(l.balance, 3)} {unitLabel(it.unit)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function HistoryTab({ data }: { data: Masters }) {
  const { lang, tr, unitLabel } = useI18n();
  const today = todayIST();
  const [from, setFrom] = useState(addDaysLocal(today, -30));
  const [to, setTo] = useState(today);
  const [type, setType] = useState<"" | ItemType>("");
  const moves = useJson<{ moves: MoveDTO[] }>(`/api/inventory/moves?from=${from}&to=${to}${type ? `&type=${type}` : ""}`).data?.moves ?? [];
  const byId = new Map(data.items.map((i) => [i.id, i]));
  return (
    <div className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1">{tr("From")} <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        <label className="flex items-center gap-1">{tr("To")} <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
        <select value={type} onChange={(e) => setType(e.target.value as ItemType | "")} className="rounded border border-neutral-300 px-2 py-1">
          <option value="">{tr("All items")}</option>
          <option value="finished_good">{tr("Finished goods")}</option>
          <option value="raw_material">{tr("Raw materials")}</option>
          <option value="packing_material">{tr("Packing materials")}</option>
        </select>
        <span className="text-neutral-500">{tr("Every stock change is recorded here and never edited.")}</span>
      </div>
      <table className="w-full border-separate border-spacing-0 bg-white text-sm" data-testid="history-table">
        <thead className="bg-neutral-100 text-left text-xs uppercase text-neutral-600">
          <tr><th className="px-3 py-2">{tr("Date")}</th><th className="px-3 py-2">{tr("What happened")}</th><th className="px-3 py-2">{tr("Item")}</th><th className="px-3 py-2">{tr("Lot")}</th><th className="px-3 py-2 text-right">{tr("Qty")}</th><th className="px-3 py-2">{tr("By")}</th><th className="px-3 py-2">{tr("Ref.")}</th></tr>
        </thead>
        <tbody>
          {moves.map((m) => {
            const it = byId.get(m.itemId);
            return (
              <tr key={m.id} className="border-b border-neutral-100">
                <td className="px-3 py-1.5">{m.date}</td>
                <td className="px-3 py-1.5">{tr(MOVE_LABEL[m.type])}{m.note && <span className="block text-xs text-neutral-500">{tr(m.note)}</span>}</td>
                <td className="px-3 py-1.5">{it ? itemNames(it, lang).primary : m.itemId}</td>
                <td className="px-3 py-1.5 font-mono text-xs">{m.lotNo}</td>
                <td className={`tabular px-3 py-1.5 text-right ${m.qty < 0 ? "text-red-700" : "text-emerald-700"}`}>{m.qty > 0 ? "+" : ""}{formatNumber(m.qty, 3)} {it ? unitLabel(it.unit) : ""}</td>
                <td className="px-3 py-1.5 text-neutral-600">{m.createdBy}</td>
                <td className="px-3 py-1.5 font-mono text-xs text-neutral-500">{m.docNo}</td>
              </tr>
            );
          })}
          {moves.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-neutral-500">{tr("No stock changes in this period.")}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
