"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { type ItemDTO, type Masters, useMasters } from "@/modules/catalog/client";
import { errorText, formatNumber, itemNames, QueuedOffline, send, todayIST, useI18n } from "@/modules/platform/client";
import { RequirePermission, useSession } from "@/modules/identity/client";
import type { PurchasePlanDTO } from "../types";
import { rupees } from "./docs";
import { OrdersTab } from "./OrdersTab";
import { ReceiptsTab } from "./ReceiptsTab";
import { VendorsTab } from "@/modules/parties/client";

export type Tab = "plan" | "orders" | "receipts" | "vendors";
const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: "plan", label: "1 · What to buy", hint: "Worked out from the month's projection and recipes" },
  { key: "orders", label: "2 · Purchase orders", hint: "Send orders to vendors on WhatsApp" },
  { key: "receipts", label: "3 · Material receipts", hint: "Record what arrived — from vendors or donors" },
  { key: "vendors", label: "Vendors", hint: "Vendor list" },
];

export function PurchasesScreen() {
  return (
    <RequirePermission permission="purchases.view">
      <Purchases />
    </RequirePermission>
  );
}

/** Shared by the tabs. */
export interface Ctx {
  data: Masters;
  reload: () => Promise<void>;
  toast: (t: string) => void;
  go: (tab: Tab, extra?: Record<string, string>) => void;
  itemsById: Map<number, ItemDTO>;
}

function Purchases() {
  const { data, reload } = useMasters();
  const router = useRouter();
  const sp = useSearchParams();
  const tab = (TABS.find((t) => t.key === sp.get("tab"))?.key ?? "plan") as Tab;
  const [toastText, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toastText) return;
    const id = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(id);
  }, [toastText]);
  const itemsById = useMemo(() => new Map((data?.items ?? []).map((i) => [i.id, i])), [data]);
  const go = (t: Tab, extra: Record<string, string> = {}) => router.replace(`/purchases?${new URLSearchParams({ tab: t, ...extra })}`);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50">
      <div className="flex flex-wrap items-end gap-1 border-b border-neutral-200 bg-white px-4 pt-2" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} title={t.hint} onClick={() => go(t.key)} data-testid={`pur-tab-${t.key}`}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${tab === t.key ? "border-neutral-200 border-b-white bg-white font-semibold" : "border-transparent text-neutral-600"} ${t.key === "vendors" ? "ml-auto" : ""}`}>
            {t.label}
          </button>
        ))}
      </div>
      {!data ? (
        <div className="flex-1 animate-pulse" />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          {(() => {
            const ctx: Ctx = { data, reload, toast: setToast, go, itemsById };
            if (tab === "plan") return <PlanTab ctx={ctx} />;
            if (tab === "orders") return <OrdersTab ctx={ctx} openId={Number(sp.get("po")) || null} />;
            if (tab === "receipts") return <ReceiptsTab ctx={ctx} openId={Number(sp.get("mr")) || null} receivePo={Number(sp.get("receive")) || null} />;
            return <VendorsTab ctx={ctx} />;
          })()}
        </div>
      )}
      {toastText && <div role="status" className="fixed bottom-14 left-1/2 z-50 -translate-x-1/2 rounded-md bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg">{toastText}</div>}
    </div>
  );
}

// ---------------- 1 · what to buy ----------------

function monthOptions() {
  const t = todayIST();
  let y = Number(t.slice(0, 4));
  let m = Number(t.slice(5, 7)) - 2;
  const out: { key: string; label: string }[] = [];
  for (let i = 0; i < 8; i++) {
    if (m < 1) { m += 12; y--; }
    if (m > 12) { m -= 12; y++; }
    const key = `${y}-${String(m).padStart(2, "0")}`;
    out.push({ key, label: new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) });
    m++;
  }
  return out;
}

type Pick = { on: boolean; qty: string; supplierId: number | null };

function PlanTab({ ctx }: { ctx: Ctx }) {
  const { data, itemsById, go, toast } = ctx;
  const { lang, unitLabel } = useI18n();
  const { can } = useSession();
  const months = useMemo(() => monthOptions(), []);
  const [period, setPeriod] = useState(months[3].key); // next month
  const [plan, setPlan] = useState<PurchasePlanDTO | null>(null);
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    void fetch(`/api/purchases/plan?period=${period}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((b) => {
        const p = b.plan as PurchasePlanDTO;
        setPlan(p);
        setPicks(Object.fromEntries(p.rows.map((r) => [r.itemId, { on: r.toBuy > 0, qty: r.toBuy > 0 ? String(r.toBuy) : "", supplierId: r.supplierId }])));
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [period, nonce]);

  const vendors = data.suppliers.filter((s) => s.active);
  const vendorName = (id: number | null) => (id ? (data.suppliers.find((s) => s.id === id)?.name ?? "?") : "No vendor chosen");
  const chosen = plan?.rows.filter((r) => picks[r.itemId]?.on && Number(picks[r.itemId].qty) > 0) ?? [];
  const missingVendor = chosen.filter((r) => !picks[r.itemId].supplierId);
  const groups = new Map<number | null, typeof chosen>();
  for (const r of plan?.rows ?? []) {
    const k = picks[r.itemId]?.supplierId ?? null;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const orderCount = new Set(chosen.map((r) => picks[r.itemId].supplierId)).size;

  async function createOrders() {
    setErr(null);
    if (missingVendor.length) return setErr(`Choose a vendor for: ${missingVendor.map((r) => itemsById.get(r.itemId)?.name).join(", ")}`);
    setBusy(true);
    try {
      const lines = chosen.map((r) => ({ itemId: r.itemId, qty: Number(picks[r.itemId].qty), supplierId: picks[r.itemId].supplierId! }));
      const { ids } = await send<{ ids: number[] }>("/api/purchases/plan/orders", "POST", { lines }, `Create ${orderCount} purchase orders`);
      toast(`✓ ${ids.length} purchase order${ids.length > 1 ? "s" : ""} made. Now send ${ids.length > 1 ? "each one" : "it"} to the vendor.`);
      go("orders", ids.length === 1 ? { po: String(ids[0]) } : {});
    } catch (e) {
      if (e instanceof QueuedOffline) toast("📶 No internet — the orders will be created when the connection is back.");
      else setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const set = (id: number, p: Partial<Pick>) => setPicks((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  const estimate = (rows: typeof chosen) => rows.reduce((s, r) => s + Number(picks[r.itemId].qty) * (itemsById.get(r.itemId)?.purchasePrice ?? 0), 0);

  return (
    <div className="p-4">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-base">
          Materials needed for
          <select value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-md border border-neutral-300 bg-white px-3 py-1.5 font-semibold" data-testid="plan-month">
            {months.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setNonce((n) => n + 1)} className="rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm">↻ Recalculate</button>
        <p className="basis-full text-sm text-neutral-600">
          How it works: <b>needed</b> (this month&apos;s projection × each product&apos;s recipe) − <b>in stock</b> − <b>already ordered</b> = <b>to buy</b>. Change any quantity before ordering.
        </p>
      </div>

      {plan && plan.products.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 bg-white p-8 text-center">
          <p className="mb-2 text-lg font-medium">No projection entered for {plan.periodLabel}</p>
          <p className="mb-4 text-sm text-neutral-600">The purchase plan comes from the monthly projection. Enter it first, then come back.</p>
          <Link href={`/projections?period=${period}`} className="rounded-md bg-brand px-4 py-2 font-semibold text-white">Open {plan.periodLabel} projection →</Link>
        </div>
      )}
      {plan && plan.missingBom.length > 0 && (
        <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          ⚠ No recipe yet for {plan.missingBom.map((id) => itemsById.get(id)?.name).join(", ")} — their materials are not counted. <Link href={`/bom?item=${plan.missingBom[0]}`} className="underline">Add the recipe</Link>
        </p>
      )}

      {plan && plan.rows.length > 0 && (
        <>
          {[...groups].map(([vid, rows]) => (
            <section key={String(vid)} className="mb-4 overflow-hidden rounded-lg border border-neutral-200 bg-white" data-testid={`plan-vendor-${vid ?? "none"}`}>
              <h3 className={`flex items-center justify-between px-4 py-2 font-semibold ${vid ? "bg-neutral-50" : "bg-amber-50 text-amber-900"}`}>
                <span>{vendorName(vid)}</span>
                {vid && <span className="text-sm font-normal text-neutral-500">{data.suppliers.find((s) => s.id === vid)?.phone}</span>}
              </h3>
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-neutral-500">
                  <tr>
                    <th className="w-10 px-4 py-1.5" />
                    <th className="py-1.5">Material</th>
                    <th className="py-1.5 text-right">Needed</th>
                    <th className="py-1.5 text-right">In stock</th>
                    <th className="py-1.5 text-right">Already ordered</th>
                    <th className="w-44 py-1.5 pr-4 text-right">To buy</th>
                    <th className="w-48 py-1.5 pr-4">Vendor</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const it = itemsById.get(r.itemId)!;
                    const p = picks[r.itemId];
                    return (
                      <tr key={r.itemId} className={`border-t border-neutral-100 ${p?.on ? "" : "text-neutral-400"}`} data-testid={`plan-row-${it.name}`}>
                        <td className="px-4 py-1.5"><input type="checkbox" checked={!!p?.on} onChange={(e) => set(r.itemId, { on: e.target.checked })} aria-label={`Order ${it.name}`} className="h-4 w-4" /></td>
                        <td className="py-1.5">
                          <div className="font-medium">{itemNames(it, lang).primary}</div>
                          <div className="text-xs text-neutral-500">for {r.usedFor.map((u) => `${itemsById.get(u.itemId)?.name}`).join(", ")}</div>
                        </td>
                        <td className="tabular py-1.5 text-right">{formatNumber(r.required, 3)}</td>
                        <td className="tabular py-1.5 text-right">{formatNumber(r.inStock, 3)}</td>
                        <td className="tabular py-1.5 text-right">{r.onOrder ? formatNumber(r.onOrder, 3) : "—"}</td>
                        <td className="py-1.5 pr-4 text-right">
                          <span className="inline-flex items-center gap-1">
                            <input value={p?.qty ?? ""} onChange={(e) => set(r.itemId, { qty: e.target.value.replace(/[^0-9.]/g, ""), on: true })} inputMode="decimal" placeholder="0"
                              className={`tabular w-24 rounded border px-2 py-1 text-right ${r.toBuy > 0 ? "border-brand font-semibold" : "border-neutral-300"}`} aria-label={`Quantity to buy of ${it.name}`} />
                            <span className="w-8 text-left text-xs text-neutral-500">{unitLabel(it.unit)}</span>
                          </span>
                        </td>
                        <td className="py-1.5 pr-4">
                          <select value={p?.supplierId ?? ""} onChange={(e) => set(r.itemId, { supplierId: e.target.value ? Number(e.target.value) : null })} className="w-full rounded border border-neutral-300 px-1 py-1 text-xs" aria-label={`Vendor for ${it.name}`}>
                            <option value="">Choose…</option>
                            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          ))}
          {can("purchases.edit") && (
            <div className="sticky bottom-0 flex flex-wrap items-center gap-3 rounded-lg border border-neutral-200 bg-white p-4 shadow-lg">
              <div className="text-sm">
                {chosen.length ? (
                  <>
                    <b>{chosen.length}</b> material{chosen.length > 1 ? "s" : ""} ticked → <b>{orderCount}</b> order{orderCount > 1 ? "s" : ""} (one per vendor)
                    {estimate(chosen) > 0 && <span className="text-neutral-500"> · about {rupees(estimate(chosen))}</span>}
                  </>
                ) : (
                  <span className="text-neutral-500">Nothing to buy — stock and open orders cover this month. 👍</span>
                )}
              </div>
              {err && <p role="alert" className="basis-full rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
              <button type="button" disabled={busy || !chosen.length} onClick={() => void createOrders()} className="ml-auto rounded-md bg-brand px-5 py-2.5 text-base font-semibold text-white disabled:opacity-40" data-testid="plan-create">
                Create purchase order{orderCount > 1 ? "s" : ""} →
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
