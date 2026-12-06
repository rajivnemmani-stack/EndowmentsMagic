"use client";
import { useState } from "react";
import { errorText, formatDay, formatNumber, itemNames, QueuedOffline, send, sentForApproval, todayIST, useDraft, useI18n, useJson, whatsappText } from "@/modules/platform/client";
import { useSession } from "@/modules/identity/client";
import type { PoDTO } from "../types";
import { PO_STATUS, PoDoc, poText, rupees } from "./docs";
import type { Ctx } from "./PurchasesScreen";

export function OrdersTab({ ctx, openId }: { ctx: Ctx; openId: number | null }) {
  const { data, go } = ctx;
  const { can } = useSession();
  const { tr, locale } = useI18n();
  const [onlyOpen, setOnlyOpen] = useState(true);
  const { data: got, reload: load } = useJson<{ orders: PoDTO[] }>(`/api/purchases/orders${onlyOpen ? "?open=1" : ""}`);
  const orders = got?.orders ?? null;
  const [creating, setCreating] = useState(false);


  const vendor = (id: number) => data.suppliers.find((s) => s.id === id);
  const open = orders?.find((o) => o.id === openId) ?? null;

  return (
    <div className="flex h-full min-h-0">
      <section className="flex w-[30rem] shrink-0 flex-col border-r border-neutral-200 bg-white">
        <div className="flex items-center gap-3 border-b border-neutral-200 px-4 py-2 text-sm">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> {tr("Only open orders")}</label>
          {can("purchases.edit") && (
            <button type="button" onClick={() => { setCreating(true); go("orders"); }} className="ml-auto rounded bg-brand px-3 py-1.5 font-semibold text-white" data-testid="po-new">{tr("+ New order")}</button>
          )}
        </div>
        <ul className="min-h-0 flex-1 overflow-auto" data-testid="po-list">
          {orders?.length === 0 && <li className="p-8 text-center text-sm text-neutral-500">{onlyOpen ? tr("No open orders. Use “What to buy” to make them in one click.") : tr("No orders. Use “What to buy” to make them in one click.")}</li>}
          {orders?.map((o) => {
            const total = o.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
            const got = o.lines.filter((l) => l.receivedQty >= l.qty).length;
            return (
              <li key={o.id}>
                <button type="button" onClick={() => { setCreating(false); go("orders", { po: String(o.id) }); }} data-testid={`po-${o.poNo}`}
                  className={`block w-full border-b border-neutral-100 px-4 py-3 text-left ${o.id === openId && !creating ? "bg-orange-50" : "hover:bg-neutral-50"}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{vendor(o.supplierId)?.name}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${PO_STATUS[o.status].cls}`}>{tr(PO_STATUS[o.status].label)}</span>
                  </div>
                  <div className="mt-0.5 flex justify-between text-xs text-neutral-500">
                    <span className="font-mono">{o.poNo} · {formatDay(o.orderDate, locale)}</span>
                    <span>{tr("{n} items", { n: o.lines.length })}{total ? ` · ${rupees(total)}` : ""}{o.status === "partly_received" ? ` · ${tr("{got}/{n} received", { got, n: o.lines.length })}` : ""}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <div className="min-w-0 flex-1 overflow-auto">
        {creating ? (
          <PoEditor ctx={ctx} onDone={async (id) => { setCreating(false); await load(); go("orders", { po: String(id) }); }} onCancel={() => setCreating(false)} />
        ) : open ? (
          <PoDetail key={open.id + open.status} ctx={ctx} po={open} onChanged={load} />
        ) : (
          <p className="p-10 text-center text-neutral-500">{tr("Pick an order on the left.")}</p>
        )}
      </div>
    </div>
  );
}

function PoDetail({ ctx, po, onChanged }: { ctx: Ctx; po: PoDTO; onChanged: () => Promise<void> }) {
  const { data, itemsById, go } = ctx;
  const { can } = useSession();
  const i18n = useI18n();
  const { tr } = i18n;
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const supplier = data.suppliers.find((s) => s.id === po.supplierId);

  async function act(action: "ordered" | "cancel" | "close" | "delete", confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setErr(null);
    try {
      await send(`/api/purchases/orders/${po.id}/action`, "POST", { action }, `${action} ${po.poNo}`);
      await onChanged();
      if (action === "delete") go("orders");
    } catch (e) {
      if (sentForApproval(e)) await onChanged();
      else setErr(tr(e instanceof QueuedOffline ? e.message : errorText(e)));
    }
  }
  function sendWhatsapp() {
    whatsappText(poText(po, data.org, supplier, itemsById, i18n), supplier?.phone ?? undefined);
    if (po.status === "draft") void act("ordered");
  }

  if (editing) return <PoEditor ctx={ctx} po={po} onDone={async () => { setEditing(false); await onChanged(); }} onCancel={() => setEditing(false)} />;
  const receivable = po.status === "draft" || po.status === "ordered" || po.status === "partly_received";
  const btn = "rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm hover:bg-neutral-50";
  return (
    <div className="p-4">
      <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="po-actions">
        {can("purchases.edit") && po.status === "draft" && (
          <>
            <button type="button" onClick={sendWhatsapp} className="rounded-md bg-[#25D366] px-4 py-2 font-semibold text-white" data-testid="po-send">{tr("Send to vendor on WhatsApp")}</button>
            <button type="button" onClick={() => void act("ordered")} className={btn} title={tr("Already sent by phone or in person")}>{tr("Mark as sent")}</button>
            <button type="button" onClick={() => setEditing(true)} className={btn}>{tr("✎ Change")}</button>
          </>
        )}
        {can("purchases.receive") && receivable && (
          <button type="button" onClick={() => go("receipts", { receive: String(po.id) })} className="rounded-md bg-brand px-4 py-2 font-semibold text-white" data-testid="po-receive">{tr("📦 Goods arrived — record receipt")}</button>
        )}
        {po.status !== "draft" && supplier?.phone && <button type="button" onClick={sendWhatsapp} className={btn}>{tr("WhatsApp again")}</button>}
        <a href={`/purchases/print/order/${po.id}`} target="_blank" rel="noopener" className={btn}>{tr("🖨 Print")}</a>
        <span className="ml-auto flex gap-3 text-sm">
          {can("purchases.edit") && po.status === "draft" && <button type="button" onClick={() => void act("delete", tr("Delete draft {po}?", { po: po.poNo }))} className="text-red-600 hover:underline">{tr("Delete draft")}</button>}
          {can("purchases.edit") && po.status === "ordered" && <button type="button" onClick={() => void act("cancel", tr("Cancel order {po}? Tell the vendor too.", { po: po.poNo }))} className="text-red-600 hover:underline">{tr("Cancel order")}</button>}
          {can("purchases.edit") && po.status === "partly_received" && (
            <button type="button" onClick={() => void act("close", tr("Close this order? Use this when the rest is not coming."))} className="text-neutral-700 hover:underline">{tr("Close — rest not coming")}</button>
          )}
        </span>
      </div>
      {!supplier?.phone && po.status === "draft" && <p className="mb-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">{tr("This vendor has no mobile number saved — WhatsApp will ask you to pick the chat. Add it under Vendors.")}</p>}
      {err && <p role="alert" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      {po.receipts.length > 0 && (
        <p className="mb-3 text-sm text-neutral-600">
          {tr("Receipts:")} {po.receipts.map((r) => (
            <button key={r.id} type="button" onClick={() => go("receipts", { mr: String(r.id) })} className="mr-2 font-mono text-brand hover:underline">{r.grnNo}</button>
          ))}
        </p>
      )}
      <div className="rounded-lg shadow-sm"><PoDoc po={po} org={data.org} supplier={supplier} items={itemsById} /></div>
    </div>
  );
}

type EditLine = { itemId: number; qty: string; rate: string };

/** New order, or change a draft. */
function PoEditor({ ctx, po, onDone, onCancel }: { ctx: Ctx; po?: PoDTO; onDone: (id: number) => Promise<void>; onCancel: () => void }) {
  const { data, itemsById } = ctx;
  const { lang, unitLabel, tr } = useI18n();
  const blank = { supplierId: 0, expectedDate: "", notes: "", lines: [] as EditLine[] };
  const initial = po
    ? { supplierId: po.supplierId, expectedDate: po.expectedDate ?? "", notes: po.notes ?? "", lines: po.lines.map((l) => ({ itemId: l.itemId, qty: String(l.qty), rate: l.rate == null ? "" : String(l.rate) })) }
    : blank;
  const [f, setF, clear] = useDraft(po ? `po.${po.id}` : "po.new", initial);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const materials = data.items.filter((i) => i.itemType !== "finished_good" && i.active && !f.lines.some((l) => l.itemId === i.id));
  const theirs = materials.filter((i) => i.preferredSupplierId === f.supplierId);
  const others = materials.filter((i) => i.preferredSupplierId !== f.supplierId);
  const total = f.lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);

  function add(id: number) {
    const it = itemsById.get(id);
    setF({ ...f, lines: [...f.lines, { itemId: id, qty: "", rate: it?.purchasePrice != null ? String(it.purchasePrice) : "" }] });
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!f.supplierId) return setErr(tr("Choose the vendor"));
    if (!f.lines.length) return setErr(tr("Add at least one item"));
    const bad = f.lines.find((l) => !(Number(l.qty) > 0));
    if (bad) return setErr(tr("Enter a quantity for {item}", { item: itemNames(itemsById.get(bad.itemId)!, lang).primary }));
    setBusy(true);
    const payload = { supplierId: f.supplierId, expectedDate: f.expectedDate || null, notes: f.notes || null, lines: f.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: l.rate === "" ? null : Number(l.rate) })) };
    try {
      if (po) {
        await send(`/api/purchases/orders/${po.id}`, "PUT", payload, `Change ${po.poNo}`);
        clear();
        await onDone(po.id);
      } else {
        const { id } = await send<{ id: number }>("/api/purchases/orders", "POST", payload, "New purchase order");
        clear();
        await onDone(id);
      }
    } catch (e2) {
      if (sentForApproval(e2) && po) {
        clear();
        await onDone(po.id);
        return;
      }
      setErr(e2 instanceof QueuedOffline ? tr("No internet — saved on this computer; it will be sent when the connection is back.") : tr(errorText(e2)));
    } finally {
      setBusy(false);
    }
  }
  const field = "rounded-md border border-neutral-300 px-3 py-2";
  return (
    <form onSubmit={save} className="max-w-3xl space-y-4 p-6" data-testid="po-editor">
      <h2 className="text-lg font-semibold">{po ? tr("Change {po}", { po: po.poNo }) : tr("New purchase order")}</h2>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Vendor *")}</span>
          <select value={f.supplierId || ""} onChange={(e) => setF({ ...f, supplierId: Number(e.target.value) })} className={`${field} w-full`} data-testid="po-vendor">
            <option value="">{tr("Choose…")}</option>
            {data.suppliers.filter((s) => s.active || s.id === f.supplierId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Deliver by")}</span>
          <input type="date" min={todayIST()} value={f.expectedDate} onChange={(e) => setF({ ...f, expectedDate: e.target.value })} className={`${field} w-full`} />
        </label>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-neutral-500"><tr><th className="py-1">{tr("Item")}</th><th className="w-40 text-right">{tr("Quantity")}</th><th className="w-32 text-right">{tr("Rate (₹)")}</th><th className="w-32 text-right">{tr("Amount")}</th><th className="w-8" /></tr></thead>
        <tbody>
          {f.lines.map((l, i) => {
            const it = itemsById.get(l.itemId)!;
            const upd = (p: Partial<EditLine>) => setF({ ...f, lines: f.lines.map((x, k) => (k === i ? { ...x, ...p } : x)) });
            return (
              <tr key={l.itemId} className="border-t border-neutral-100">
                <td className="py-1.5 font-medium">{itemNames(it, lang).primary}</td>
                <td className="text-right"><input value={l.qty} onChange={(e) => upd({ qty: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className="tabular w-24 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Quantity of {item}", { item: itemNames(it, lang).primary })} /> <span className="text-xs text-neutral-500">{unitLabel(it.unit)}</span></td>
                <td className="text-right"><input value={l.rate} onChange={(e) => upd({ rate: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className="tabular w-24 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Rate of {item}", { item: itemNames(it, lang).primary })} /></td>
                <td className="tabular text-right">{Number(l.qty) && Number(l.rate) ? rupees(Number(l.qty) * Number(l.rate)) : ""}</td>
                <td className="text-right"><button type="button" onClick={() => setF({ ...f, lines: f.lines.filter((_, k) => k !== i) })} aria-label={tr("Remove {name}", { name: itemNames(it, lang).primary })} className="px-2 text-neutral-400 hover:text-red-600">✕</button></td>
              </tr>
            );
          })}
        </tbody>
        {total > 0 && <tfoot><tr><td colSpan={3} className="pt-2 text-right font-semibold">{tr("Total")}</td><td className="tabular pt-2 text-right font-semibold">{rupees(total)}</td><td /></tr></tfoot>}
      </table>
      <select value="" onChange={(e) => e.target.value && add(Number(e.target.value))} className={`${field} w-full`} aria-label={tr("Add item")} data-testid="po-add">
        <option value="">{tr("+ Add an item…")}</option>
        {theirs.length > 0 && <optgroup label={tr("Usually from this vendor")}>{theirs.map((i) => <option key={i.id} value={i.id}>{itemNames(i, lang).primary} ({unitLabel(i.unit)})</option>)}</optgroup>}
        <optgroup label={tr("Other materials")}>{others.map((i) => <option key={i.id} value={i.id}>{itemNames(i, lang).primary} ({unitLabel(i.unit)})</option>)}</optgroup>
      </select>
      <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder={tr("Note for the vendor (optional)")} className={`${field} w-full`} />
      {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="rounded-md bg-brand px-5 py-2 font-semibold text-white disabled:opacity-50" data-testid="po-save">{po ? tr("Save changes") : tr("Create order")}</button>
        <button type="button" onClick={() => { clear(); onCancel(); }} className="rounded-md border border-neutral-300 px-4 py-2">{tr("Cancel")}</button>
      </div>
      <p className="text-xs text-neutral-500">{tr("{n} items. The order gets a number like PO-2026-0001 when saved; send it to the vendor from the next screen.", { n: formatNumber(f.lines.length, 0) })}</p>
    </form>
  );
}
