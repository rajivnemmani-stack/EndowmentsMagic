"use client";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { AuditLine, errorText, isDay, QueuedOffline, send, sentForApproval, todayIST, useI18n } from "@/modules/platform/client";
import { useSession } from "@/modules/identity/client";
import type { ItemDTO, Masters } from "@/modules/catalog/client";

type Revision = {
  id: number;
  itemId: number;
  price: number;
  effectiveFrom: string;
  note: string | null;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  state: "past" | "current" | "upcoming";
};

const rs = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/**
 * Price master for finished goods. A price change is entered *with the date it starts*; past
 * prices stay as history (sales of those days used them). Scheduled changes can be withdrawn.
 */
export function PricesTab({ data }: { data: Masters }) {
  const { lang } = useI18n();
  const { can } = useSession();
  const editable = can("prices.edit");
  const [revs, setRevs] = useState<Revision[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/prices");
    if (r.ok) setRevs((await r.json()).revisions);
    else setErr((await r.json().catch(() => ({}))).message ?? "Could not load prices");
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  const products = useMemo(() => data.items.filter((i) => i.itemType === "finished_good" && i.active), [data.items]);
  const byItem = useMemo(() => {
    const m = new Map<number, Revision[]>();
    for (const r of revs ?? []) m.set(r.itemId, [...(m.get(r.itemId) ?? []), r]);
    return m;
  }, [revs]);
  const name = (it: ItemDTO) => (lang !== "en" && it.nameLocal ? `${it.name} / ${it.nameLocal}` : it.name);

  async function withdraw(r: Revision) {
    if (!confirm(`Withdraw the change to ${rs(r.price)} from ${fmt(r.effectiveFrom)}?`)) return;
    try {
      await send(`/api/prices/${r.id}`, "DELETE", undefined, "Withdraw price change");
      await load();
    } catch (e) {
      if (!sentForApproval(e)) setErr(errorText(e));
    }
  }

  if (editing) return <ChangePrices products={products} byItem={byItem} name={name} onDone={async (saved) => { setEditing(false); if (saved) await load(); }} />;

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-white p-4">
      <div className="mb-3 flex max-w-5xl items-start gap-4">
        <p className="text-sm text-neutral-600">
          Selling price of each product. To change a price, pick the date it starts — sales before that date keep the old price.
        </p>
        {editable && (
          <button type="button" onClick={() => setEditing(true)} data-testid="change-prices"
            className="ml-auto shrink-0 rounded bg-brand px-4 py-2 text-sm font-semibold text-white">
            Change prices
          </button>
        )}
      </div>
      {err && <p role="alert" className="mb-3 max-w-5xl rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {!revs ? (
        <div className="h-40 max-w-5xl animate-pulse rounded bg-neutral-100" />
      ) : (
        <table className="w-full max-w-5xl border-separate border-spacing-0 text-sm" data-testid="prices-table">
          <thead className="text-left text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              <th className="border-b border-neutral-200 px-2 py-2">Product</th>
              <th className="w-44 border-b border-neutral-200 px-2 py-2 text-right">Price today</th>
              <th className="w-64 border-b border-neutral-200 px-2 py-2">Next change</th>
              <th className="w-24 border-b border-neutral-200 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {products.map((it) => {
              const list = byItem.get(it.id) ?? [];
              const cur = list.find((r) => r.state === "current");
              const next = list.filter((r) => r.state === "upcoming").at(-1);
              return (
                <Fragment key={it.id}>
                  <tr className="hover:bg-neutral-50">
                    <td className="border-b border-neutral-100 px-2 py-2">{name(it)} <span className="text-xs text-neutral-500">/ {it.unit}</span></td>
                    <td className="border-b border-neutral-100 px-2 py-2 text-right">
                      {cur ? (
                        <>
                          <b className="tabular-nums">{rs(cur.price)}</b>
                          <div className="text-xs text-neutral-500">since {fmt(cur.effectiveFrom)}</div>
                        </>
                      ) : (
                        <span className="text-amber-700">Not set</span>
                      )}
                    </td>
                    <td className="border-b border-neutral-100 px-2 py-2">
                      {next ? (
                        <span>
                          <b className="tabular-nums">{rs(next.price)}</b> from {fmt(next.effectiveFrom)}
                          {editable && (
                            <button type="button" onClick={() => void withdraw(next)} className="ml-2 text-xs text-red-700 underline">Withdraw</button>
                          )}
                        </span>
                      ) : (
                        <span className="text-neutral-400">—</span>
                      )}
                    </td>
                    <td className="border-b border-neutral-100 px-2 py-2 text-right">
                      {list.length > 0 && (
                        <button type="button" onClick={() => setOpen(open === it.id ? null : it.id)} aria-expanded={open === it.id} className="text-xs text-brand underline">
                          History ({list.length})
                        </button>
                      )}
                    </td>
                  </tr>
                  {open === it.id && (
                    <tr>
                      <td colSpan={4} className="border-b border-neutral-200 bg-neutral-50 px-6 py-2">
                        <table className="w-full text-xs">
                          <tbody>
                            {list.map((r) => (
                              <tr key={r.id}>
                                <td className="py-1 pr-4">from <b>{fmt(r.effectiveFrom)}</b></td>
                                <td className="py-1 pr-4 text-right tabular-nums">{rs(r.price)}</td>
                                <td className="py-1 pr-4">
                                  {r.state === "current" ? <span className="rounded bg-green-100 px-1.5 text-green-800">in force</span> : r.state === "upcoming" ? <span className="rounded bg-blue-100 px-1.5 text-blue-800">scheduled</span> : <span className="text-neutral-500">earlier</span>}
                                </td>
                                <td className="py-1 pr-4 text-neutral-600">{r.note}</td>
                                <td className="py-1 text-neutral-500"><AuditLine updatedBy={r.updatedBy} updatedAt={r.updatedAt} createdBy={r.createdBy} createdAt={r.createdAt} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ChangePrices({ products, byItem, name, onDone }: {
  products: ItemDTO[];
  byItem: Map<number, Revision[]>;
  name: (it: ItemDTO) => string;
  onDone: (saved: boolean) => Promise<void>;
}) {
  const today = todayIST();
  const [from, setFrom] = useState(today);
  const [note, setNote] = useState("");
  const [vals, setVals] = useState<Record<number, string>>({});
  const [pct, setPct] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const current = (id: number) => byItem.get(id)?.find((r) => r.state === "current")?.price;

  const filled = products.filter((p) => (vals[p.id] ?? "").trim() !== "");
  const bad = filled.filter((p) => !(Number(vals[p.id]) >= 0) || !/^\d+(\.\d{1,2})?$/.test(vals[p.id].trim()));

  function applyPct() {
    const p = Number(pct);
    if (!Number.isFinite(p) || p === 0) return;
    const next = { ...vals };
    for (const it of products) {
      const c = current(it.id);
      if (c != null) next[it.id] = String(Math.round(c * (1 + p / 100)));
    }
    setVals(next);
  }

  async function save() {
    setErr(null);
    if (!isDay(from) || from < today) return setErr("The new prices can start today or later.");
    if (!filled.length) return setErr("Enter at least one new price.");
    if (bad.length) return setErr(`Check the price of ${bad[0].name}.`);
    setBusy(true);
    try {
      await send("/api/prices", "POST", { effectiveFrom: from, note: note.trim() || null, prices: filled.map((p) => ({ itemId: p.id, price: Number(vals[p.id]) })) }, "Change prices");
      await onDone(true);
    } catch (e) {
      if (e instanceof QueuedOffline || sentForApproval(e)) await onDone(false);
      else setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-white p-4">
      <div className="max-w-3xl">
        <h2 className="text-lg font-semibold">Change prices</h2>
        <p className="mb-4 text-sm text-neutral-600">Fill in only the products whose price changes. Leave the rest empty.</p>
        <div className="mb-4 flex flex-wrap items-end gap-4 rounded border border-neutral-200 bg-neutral-50 p-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium">New prices start on</span>
            <input type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-neutral-300 px-2 py-1.5" data-testid="price-from" />
          </label>
          <label className="min-w-56 flex-1 text-sm">
            <span className="mb-1 block font-medium">Reason (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. ghee price went up" className="w-full rounded border border-neutral-300 px-2 py-1.5" />
          </label>
          <div className="text-sm">
            <span className="mb-1 block font-medium">Change all by</span>
            <span className="flex gap-1">
              <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="decimal" placeholder="10" aria-label="Percent" className="w-16 rounded border border-neutral-300 px-2 py-1.5 text-right" />
              <span className="self-center">%</span>
              <button type="button" onClick={applyPct} className="rounded border border-neutral-300 bg-white px-2 py-1.5 hover:bg-neutral-100">Fill in</button>
            </span>
          </div>
        </div>
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-neutral-600">
            <tr>
              <th className="border-b border-neutral-200 px-2 py-2">Product</th>
              <th className="w-32 border-b border-neutral-200 px-2 py-2 text-right">Price now</th>
              <th className="w-40 border-b border-neutral-200 px-2 py-2 text-right">New price (₹)</th>
            </tr>
          </thead>
          <tbody>
            {products.map((it) => {
              const c = current(it.id);
              const v = vals[it.id] ?? "";
              const n = Number(v);
              return (
                <tr key={it.id}>
                  <td className="border-b border-neutral-100 px-2 py-1.5">{name(it)} <span className="text-xs text-neutral-500">/ {it.unit}</span></td>
                  <td className="border-b border-neutral-100 px-2 py-1.5 text-right tabular-nums text-neutral-600">{c != null ? rs(c) : "—"}</td>
                  <td className="border-b border-neutral-100 px-2 py-1.5 text-right">
                    <input value={v} inputMode="decimal" aria-label={`New price of ${it.name}`} onChange={(e) => setVals({ ...vals, [it.id]: e.target.value })}
                      className={`w-28 rounded border px-2 py-1 text-right ${bad.includes(it) ? "border-red-500" : "border-neutral-300"}`} />
                    {v && c != null && n !== c && Number.isFinite(n) && (
                      <div className={`text-xs ${n > c ? "text-amber-700" : "text-green-700"}`}>{n > c ? "▲" : "▼"} {Math.abs(((n - c) / (c || 1)) * 100).toFixed(0)}%</div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {err && <p role="alert" className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" disabled={busy} onClick={() => void save()} data-testid="save-prices" className="rounded bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">
            Save {filled.length ? `${filled.length} new price${filled.length > 1 ? "s" : ""}` : ""}
          </button>
          <button type="button" onClick={() => void onDone(false)} className="rounded border border-neutral-300 px-4 py-2">Cancel</button>
        </div>
      </div>
    </div>
  );
}
