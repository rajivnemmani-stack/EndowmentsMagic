"use client";
import { useCallback, useEffect, useState } from "react";
import { addDays, errorText, formatDay, itemNames, QueuedOffline, Rich, send, sendNow, sentForApproval, todayIST, useDraft, useI18n, useJson, type Vars, whatsappText } from "@/modules/platform/client";
import { useSession } from "@/modules/identity/client";
import type { GrnDTO, PoDTO } from "../types";
import type { ItemDTO } from "@/modules/catalog/client";
import { ReceiptDoc, receiptText, rupees } from "./docs";
import type { Ctx } from "./PurchasesScreen";

type Mode = null | "po" | "vendor" | "donor";

/** Material receipts: list + "record what arrived" (against an order, direct from a vendor, or a donation). */
export function ReceiptsTab({ ctx, openId, receivePo }: { ctx: Ctx; openId: number | null; receivePo: number | null }) {
  const { data, go, trade } = ctx;
  const { can } = useSession();
  const { tr, locale } = useI18n();
  const { data: got, reload: load } = useJson<{ receipts: GrnDTO[] }>(`/api/purchases/receipts?from=${addDays(todayIST(), -120)}`);
  const list = got?.receipts ?? null;
  const [mode, setMode] = useState<Mode>(receivePo ? "po" : null);
  const [creating, setCreating] = useState(!!receivePo);


  const open = list?.find((g) => g.id === openId) ?? null;
  const from = (g: GrnDTO) => (g.source === "donor" ? g.donor?.name : data.suppliers.find((s) => s.id === g.supplierId)?.name);
  const saved = async (id: number) => {
    setCreating(false);
    setMode(null);
    await load();
    go("receipts", { mr: String(id) });
  };

  return (
    <div className="flex h-full min-h-0">
      {/* on a phone: the list, or the open one (with a way back), not both side by side */}
      <section className={`${creating || open ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r border-neutral-200 bg-white md:w-[28rem]`}>
        <div className="border-b border-neutral-200 p-3">
          {can("purchases.receive") && (
            <button type="button" onClick={() => { setCreating(true); setMode(trade ? "vendor" : null); go("receipts"); }} className="w-full rounded-md bg-brand px-4 py-2.5 text-base font-semibold text-white" data-testid="mr-new">
              {trade ? tr("📦 Add stock bought") : tr("📦 Record material received")}
            </button>
          )}
        </div>
        <ul className="min-h-0 flex-1 overflow-auto" data-testid="mr-list">
          {list?.length === 0 && <li className="p-8 text-center text-sm text-neutral-500">{trade ? tr("Nothing bought in the last 4 months.") : tr("No material receipts in the last 4 months.")}</li>}
          {list?.map((g) => {
            const total = g.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
            return (
              <li key={g.id}>
                <button type="button" onClick={() => { setCreating(false); go("receipts", { mr: String(g.id) }); }} data-testid={`mr-${g.grnNo}`}
                  className={`block w-full border-b border-neutral-100 px-4 py-3 text-left ${g.id === openId && !creating ? "bg-orange-50" : "hover:bg-neutral-50"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{from(g)}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${g.source === "donor" ? "bg-purple-50 text-purple-800" : "bg-sky-50 text-sky-800"}`}>{g.source === "donor" ? tr("Donation") : g.poNo ? tr("Against order") : tr("Vendor")}</span>
                  </div>
                  <div className="mt-0.5 flex justify-between text-xs text-neutral-500">
                    <span className="font-mono">{g.grnNo} · {formatDay(g.receivedOn, locale)}</span>
                    <span>{g.lines.length === 1 ? tr("1 item") : tr("{n} items", { n: g.lines.length })}{total ? ` · ${rupees(total)}` : ""}</span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <div className={`${creating || open ? "block" : "hidden md:block"} min-w-0 flex-1 overflow-auto`}>
        {!creating && open && (
          <button type="button" onClick={() => go("receipts")} className="px-4 pt-3 text-sm text-neutral-500 hover:underline md:hidden">{tr("← back")}</button>
        )}
        {creating ? (
          mode === null ? (
            <ChooseMode onPick={setMode} trade={trade} />
          ) : (
            <ReceiptForm key={mode + (receivePo ?? "")} ctx={ctx} mode={mode} receivePo={receivePo} onBack={() => (trade ? setCreating(false) : setMode(null))} onSaved={saved} />
          )
        ) : open ? (
          <ReceiptDetail ctx={ctx} grn={open} />
        ) : (
          <p className="p-10 text-center text-neutral-500">{trade ? tr("Pick a purchase on the left, or add stock you bought.") : tr("Pick a receipt on the left, or record new material.")}</p>
        )}
      </div>
    </div>
  );
}

function ChooseMode({ onPick, trade }: { onPick: (m: Mode) => void; trade: boolean }) {
  const { tr } = useI18n();
  const card = "flex flex-col items-start gap-1 rounded-xl border-2 border-neutral-200 bg-white p-5 text-left hover:border-brand hover:bg-orange-50";
  return (
    <div className="mx-auto max-w-3xl p-8">
      <h2 className="mb-4 text-xl font-semibold">{trade ? tr("How did the stock come in?") : tr("Where did the material come from?")}</h2>
      <div className={`grid gap-4 ${trade ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
        <button type="button" onClick={() => onPick("po")} className={card} data-testid="mr-mode-po">
          <span className="text-3xl">🧾</span><span className="text-lg font-semibold">{tr("We ordered it")}</span>
          <span className="text-sm text-neutral-600">{tr("Delivery against a purchase order. Everything is filled in for you.")}</span>
        </button>
        <button type="button" onClick={() => onPick("vendor")} className={card} data-testid="mr-mode-vendor">
          <span className="text-3xl">🚚</span><span className="text-lg font-semibold">{tr("Bought — no order")}</span>
          <span className="text-sm text-neutral-600">{tr("A vendor delivered without a purchase order.")}</span>
        </button>
        {!trade && (
          <button type="button" onClick={() => onPick("donor")} className={card} data-testid="mr-mode-donor">
            <span className="text-3xl">🙏</span><span className="text-lg font-semibold">{tr("Donation")}</span>
            <span className="text-sm text-neutral-600">{tr("Given by a devotee or donor. Prints a thank-you receipt.")}</span>
          </button>
        )}
      </div>
    </div>
  );
}

type Line = { key: string; itemId: number; poLineId?: number; ordered?: number; qty: string; rate: string; expiryDate: string };
type Form = {
  poId: number;
  supplierId: number;
  donor: { name: string; phone: string; address: string; pan: string };
  receivedOn: string;
  invoiceNo: string;
  notes: string;
  /** a trader's purchase: paid on the spot (cash / online) or on credit (owed to the vendor) */
  paid?: "cash" | "online" | "credit";
  lines: Line[];
};

function ReceiptForm({ ctx, mode, receivePo, onBack, onSaved }: { ctx: Ctx; mode: Exclude<Mode, null>; receivePo: number | null; onBack: () => void; onSaved: (id: number) => Promise<void> }) {
  const { data, itemsById, toast } = ctx;
  const { lang, unitLabel, tr, locale } = useI18n();
  const today = todayIST();
  const blank: Form = { poId: 0, supplierId: 0, donor: { name: "", phone: "", address: "", pan: "" }, receivedOn: today, invoiceNo: "", notes: "", lines: [] };
  const [f, setF, clear] = useDraft<Form>(`receipt.${mode}`, blank);
  const [orders, setOrders] = useState<PoDTO[]>([]);
  const [donors, setDonors] = useState<{ name: string; phone: string | null; address: string | null; pan: string | null }[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { can } = useSession();
  const vendors = data.suppliers.filter((s) => s.active);
  // a new shop has no vendors yet: add one right here instead of a trip to Vendors
  const canAddVendor = ctx.trade && mode === "vendor" && can("purchases.edit");
  const [newVendor, setNewVendor] = useState<{ name: string; phone: string } | null>(null);
  const addingVendor = canAddVendor && (newVendor !== null || vendors.length === 0);
  const nv = newVendor ?? { name: "", phone: "" };

  const fillFromPo = useCallback((po: PoDTO) => {
    setF((cur) => ({
      ...cur,
      poId: po.id,
      supplierId: po.supplierId,
      // "everything that's still due has arrived" — the common case; change only what's different
      lines: po.lines.map((l) => ({ key: String(l.id), itemId: l.itemId, poLineId: l.id, ordered: Math.max(0, l.qty - l.receivedQty), qty: String(Math.max(0, +(l.qty - l.receivedQty).toFixed(3))), rate: l.rate == null ? "" : String(l.rate), expiryDate: "" })),
    }));
  }, [setF]);

  useEffect(() => {
    // nothing is set after the form closes or the mode changes
    let live = true;
    if (mode === "po")
      void fetch("/api/purchases/orders?open=1").then(async (r) => {
        if (!r.ok) return;
        const list = (await r.json()).orders as PoDTO[];
        if (!live) return;
        setOrders(list);
        const want = receivePo ? list.find((o) => o.id === receivePo) : undefined;
        if (want) fillFromPo(want);
      });
    if (mode === "donor")
      void fetch("/api/purchases/donors").then(async (r) => {
        if (!r.ok) return;
        const { donors } = await r.json();
        if (live) setDonors(donors);
      });
    return () => {
      live = false;
    };
  }, [mode, receivePo, fillFromPo]);

  // a temple buys materials and makes its products; a trader buys the products themselves
  const pickable = data.items.filter((i) => i.active && (mode === "donor" || ctx.trade ? true : i.itemType !== "finished_good") && !f.lines.some((l) => l.itemId === i.id));
  const add = (id: number) => {
    const it = itemsById.get(id)!;
    setF({ ...f, lines: [...f.lines, { key: `n${id}`, itemId: id, qty: "", rate: mode === "vendor" && it.purchasePrice != null ? String(it.purchasePrice) : "", expiryDate: "" }] });
  };
  const upd = (i: number, p: Partial<Line>) => setF({ ...f, lines: f.lines.map((x, k) => (k === i ? { ...x, ...p } : x)) });
  const setDonorName = (name: string) => {
    const known = donors.find((d) => d.name.toLowerCase() === name.trim().toLowerCase());
    setF({ ...f, donor: known && !f.donor.phone ? { name, phone: known.phone ?? "", address: known.address ?? "", pan: known.pan ?? "" } : { ...f.donor, name } });
  };
  const setDonorPhone = (phone: string) => {
    const digits = phone.replace(/\D/g, "");
    const known = digits.length >= 10 ? donors.find((d) => d.phone?.replace(/\D/g, "").endsWith(digits.slice(-10))) : undefined;
    setF({ ...f, donor: known && !f.donor.name ? { name: known.name, phone, address: known.address ?? "", pan: known.pan ?? "" } : { ...f.donor, phone } });
  };
  const total = f.lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.rate) || 0), 0);
  // a trader's goods that don't expire need no use-by date
  const showExpiry = !ctx.trade || f.lines.some((l) => itemsById.get(l.itemId)?.shelfLifeDays != null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const lines = f.lines.filter((l) => Number(l.qty) > 0);
    if (mode === "po" && !f.poId) return setErr(tr("Pick the purchase order"));
    if (mode === "vendor" && addingVendor && !nv.name.trim()) return setErr(tr("Enter the vendor's name"));
    if (mode === "vendor" && !addingVendor && !f.supplierId) return setErr(tr("Pick the vendor"));
    if (mode === "donor" && !f.donor.name.trim()) return setErr(tr("Enter the donor's name"));
    if (!lines.length) return setErr(tr("Enter the quantity received for at least one item"));
    const base = { receivedOn: f.receivedOn, invoiceNo: f.invoiceNo || null, notes: f.notes || null };
    let supplierId = f.supplierId;
    if (mode === "vendor" && addingVendor) {
      setBusy(true);
      try {
        // straight to the server, never the offline queue: a retry must not make the vendor twice
        const made = await sendNow<{ supplier?: { id: number } }>("/api/suppliers", "POST", { name: nv.name.trim(), phone: nv.phone.trim() || null, active: true });
        if (!made.supplier) throw new Error("approval");
        supplierId = made.supplier.id;
        setF({ ...f, supplierId });
        setNewVendor(null);
        await ctx.reload();
      } catch (e2) {
        setBusy(false);
        if (sentForApproval(e2) || (e2 instanceof Error && e2.message === "approval")) {
          setNewVendor(null);
          return setErr(tr("The new vendor is waiting for approval. Add the stock once it is approved."));
        }
        return setErr(tr(errorText(e2)));
      }
    }
    const body =
      mode === "po"
        ? { ...base, poId: f.poId, lines: f.lines.map((l) => ({ poLineId: l.poLineId!, qty: Number(l.qty) || 0, rate: l.rate === "" ? null : Number(l.rate), expiryDate: l.expiryDate || null })) }
        : {
            ...base,
            source: mode,
            supplierId: mode === "vendor" ? supplierId : null,
            paid: mode === "vendor" && ctx.trade && (f.paid ?? "cash") !== "credit" ? (f.paid ?? "cash") : null,
            donor: mode === "donor" ? { name: f.donor.name, phone: f.donor.phone || null, address: f.donor.address || null, pan: f.donor.pan || null } : null,
            lines: lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty), rate: l.rate === "" ? null : Number(l.rate), expiryDate: l.expiryDate || null })),
          };
    setBusy(true);
    try {
      const r = await send<{ id: number; grnNo: string }>("/api/purchases/receipts", "POST", body, mode === "donor" ? `Donation from ${f.donor.name}` : "Material receipt");
      clear();
      toast(ctx.trade ? tr("✓ {no} saved. The stock is added.", { no: r.grnNo }) : tr("✓ {no} saved — stock added to inventory.", { no: r.grnNo }));
      await onSaved(r.id);
    } catch (e2) {
      if (e2 instanceof QueuedOffline) {
        clear();
        toast(tr("📶 No internet — receipt saved on this computer. It will be recorded (and numbered) when the connection is back."));
        onBack();
      } else setErr(tr(errorText(e2)));
    } finally {
      setBusy(false);
    }
  }

  const field = "w-full rounded-md border border-neutral-300 px-3 py-2";
  const po = orders.find((o) => o.id === f.poId);
  return (
    <form onSubmit={save} className="max-w-4xl space-y-4 p-6" data-testid={`mr-form-${mode}`}>
      <div className="flex items-center gap-3">
        <button type="button" onClick={onBack} className="text-sm text-neutral-500 hover:underline">{tr("← back")}</button>
        <h2 className="text-lg font-semibold">{mode === "po" ? tr("Goods arrived against an order") : mode === "vendor" ? (ctx.trade ? tr("Stock bought") : tr("Bought from a vendor (no order)")) : tr("Donation received")}</h2>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {mode === "po" && (
          <label className="block text-sm sm:col-span-2"><span className="mb-1 block font-medium">{tr("Purchase order *")}</span>
            <select value={f.poId || ""} onChange={(e) => { const o = orders.find((x) => x.id === Number(e.target.value)); if (o) fillFromPo(o); }} className={field} data-testid="mr-po">
              <option value="">{tr("Choose…")}</option>
              {orders.map((o) => <option key={o.id} value={o.id}>{o.poNo} — {data.suppliers.find((s) => s.id === o.supplierId)?.name} ({formatDay(o.orderDate, locale)})</option>)}
            </select>
            {orders.length === 0 && <span className="mt-1 block text-xs text-neutral-500">{tr("No open orders. Use “Bought — no order” instead.")}</span>}
          </label>
        )}
        {mode === "vendor" && (
          <label className="block text-sm sm:col-span-2"><span className="mb-1 block font-medium">{tr("Vendor *")}</span>
            {addingVendor ? (
              <span className="flex gap-2">
                <input value={nv.name} onChange={(e) => setNewVendor({ ...nv, name: e.target.value })} className={field} name="vendorName" placeholder={tr("New vendor's name")} aria-label={tr("New vendor's name")} data-testid="mr-new-vendor-name" />
                <input value={nv.phone} onChange={(e) => setNewVendor({ ...nv, phone: e.target.value })} inputMode="tel" className={`${field} max-w-40`} name="vendorPhone" placeholder={tr("Mobile (optional)")} aria-label={tr("New vendor's mobile")} />
                {vendors.length > 0 && <button type="button" onClick={() => setNewVendor(null)} className="shrink-0 text-sm text-neutral-500 underline">{tr("Cancel")}</button>}
              </span>
            ) : (
              <select value={f.supplierId || ""} onChange={(e) => (e.target.value === "new" ? setNewVendor({ name: "", phone: "" }) : setF({ ...f, supplierId: Number(e.target.value) }))} className={field} data-testid="mr-vendor">
                <option value="">{tr("Choose…")}</option>
                {vendors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                {canAddVendor && <option value="new">{tr("+ New vendor…")}</option>}
              </select>
            )}
          </label>
        )}
        {mode === "donor" && (
          <>
            <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Donor name *")}</span>
              <input value={f.donor.name} onChange={(e) => setDonorName(e.target.value)} list="donor-names" className={field} name="donorName" autoComplete="off" data-testid="mr-donor-name" />
              <datalist id="donor-names">{donors.map((d) => <option key={d.name + d.phone} value={d.name}>{d.phone ?? ""}</option>)}</datalist>
            </label>
            <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Mobile (for WhatsApp receipt)")}</span>
              <input value={f.donor.phone} onChange={(e) => setDonorPhone(e.target.value)} inputMode="tel" className={field} name="donorPhone" />
            </label>
          </>
        )}
        <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Date received")}</span>
          <input type="date" max={today} value={f.receivedOn} onChange={(e) => setF({ ...f, receivedOn: e.target.value })} className={field} />
        </label>
        {mode === "donor" ? (
          <>
            <label className="block text-sm sm:col-span-2"><span className="mb-1 block font-medium">{tr("Address / place")}</span>
              <input value={f.donor.address} onChange={(e) => setF({ ...f, donor: { ...f.donor, address: e.target.value } })} className={field} />
            </label>
            <label className="block text-sm"><span className="mb-1 block font-medium">PAN <span className="font-normal text-neutral-500">{tr("(only if 80G receipt needed)")}</span></span>
              <input value={f.donor.pan} onChange={(e) => setF({ ...f, donor: { ...f.donor, pan: e.target.value.toUpperCase() } })} maxLength={10} className={`${field} font-mono`} placeholder="ABCDE1234F" />
            </label>
          </>
        ) : (
          <label className="block text-sm"><span className="mb-1 block font-medium">{tr("Vendor bill no.")}</span>
            <input value={f.invoiceNo} onChange={(e) => setF({ ...f, invoiceNo: e.target.value })} className={field} placeholder={tr("optional")} />
          </label>
        )}
        {mode === "vendor" && ctx.trade && (
          <div className="text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">{tr("Paid")}</span>
            <div className="inline-flex w-full rounded-lg border border-neutral-300 bg-white p-0.5 sm:w-auto" role="group">
              {(["cash", "online", "credit"] as const).map((p) => (
                <button key={p} type="button" aria-pressed={(f.paid ?? "cash") === p} onClick={() => setF({ ...f, paid: p })} data-testid={`mr-paid-${p}`}
                  className={`flex-1 rounded-md px-4 py-1.5 sm:flex-none ${(f.paid ?? "cash") === p ? "bg-neutral-900 font-semibold text-white" : "text-neutral-700"}`}>
                  {p === "cash" ? tr("Cash") : p === "online" ? tr("Online") : tr("Not yet (on credit)")}
                </button>
              ))}
            </div>
            {(f.paid ?? "cash") === "credit" && <span className="mt-1 block text-xs text-neutral-500">{tr("It shows under Money spent as owed to the vendor until you pay.")}</span>}
          </div>
        )}
      </div>

      {mode === "po" && po && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><Rich text="Filled in as {all}. If something came short, change that quantity. Put 0 for items that didn't come." parts={{ all: <b>{tr("everything arrived")}</b> }} /></p>}

      {(mode !== "po" || f.poId > 0) && (
        <table className="w-full text-sm" data-testid="mr-lines">
          <thead className="text-left text-xs uppercase text-neutral-500">
            <tr>
              <th className="py-1">{tr("Item")}</th>
              {mode === "po" && <th className="w-28 text-right">{tr("Still due")}</th>}
              <th className="w-40 text-right">{tr("Received")}</th>
              <th className="w-32 text-right">{mode === "donor" ? tr("Est. value/unit ₹") : tr("Rate ₹")}</th>
              {showExpiry && <th className="w-40 pl-3">{tr("Use-by date")}</th>}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {f.lines.map((l, i) => {
              const it = itemsById.get(l.itemId)!;
              const short = l.ordered !== undefined && Number(l.qty) < l.ordered;
              return (
                <tr key={l.key} className="border-t border-neutral-100">
                  <td className="py-1.5 font-medium">{itemNames(it, lang).primary}</td>
                  {mode === "po" && <td className="tabular text-right text-neutral-500">{l.ordered} {unitLabel(it.unit)}</td>}
                  <td className="text-right">
                    <input value={l.qty} onChange={(e) => upd(i, { qty: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" aria-label={tr("Received quantity of {item}", { item: itemNames(it, lang).primary })}
                      className={`tabular w-24 rounded border px-2 py-1 text-right ${short ? "border-amber-400 bg-amber-50" : "border-neutral-300"}`} /> <span className="text-xs text-neutral-500">{unitLabel(it.unit)}</span>
                  </td>
                  <td className="text-right"><input value={l.rate} onChange={(e) => upd(i, { rate: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" placeholder={mode === "donor" ? tr("optional") : ""} className="tabular w-24 rounded border border-neutral-300 px-2 py-1 text-right" aria-label={tr("Rate of {item}", { item: itemNames(it, lang).primary })} /></td>
                  {showExpiry && <td className="pl-3">
                    <input type="date" min={f.receivedOn} value={l.expiryDate} onChange={(e) => upd(i, { expiryDate: e.target.value })} className="rounded border border-neutral-300 px-1 py-1 text-xs" aria-label={tr("Use-by date of {item}", { item: itemNames(it, lang).primary })} title={autoExpiry(it, f.receivedOn, tr, locale)} />
                    {!l.expiryDate && <div className="text-[11px] text-neutral-400">{autoExpiry(it, f.receivedOn, tr, locale)}</div>}
                  </td>}
                  <td className="text-right">{mode !== "po" && <button type="button" onClick={() => setF({ ...f, lines: f.lines.filter((_, k) => k !== i) })} aria-label={tr("Remove {name}", { name: itemNames(it, lang).primary })} className="px-2 text-neutral-400 hover:text-red-600">✕</button>}</td>
                </tr>
              );
            })}
          </tbody>
          {total > 0 && <tfoot><tr><td colSpan={mode === "po" ? 3 : 2} className="pt-2 text-right font-semibold">{mode === "donor" ? tr("Estimated value") : tr("Total")}</td><td className="tabular pt-2 text-right font-semibold">{rupees(total)}</td><td colSpan={showExpiry ? 2 : 1} /></tr></tfoot>}
        </table>
      )}
      {mode !== "po" && (
        <select value="" onChange={(e) => e.target.value && add(Number(e.target.value))} className={field} aria-label={tr("Add item")} data-testid="mr-add">
          <option value="">{tr("+ Add an item…")}</option>
          {(["raw_material", "packing_material", "finished_good"] as const).map((t) => {
            const opts = pickable.filter((i) => i.itemType === t);
            return opts.length ? <optgroup key={t} label={t === "raw_material" ? tr("Raw materials") : t === "packing_material" ? tr("Packing materials") : ctx.trade ? tr("Products") : tr("Finished goods")}>{opts.map((i) => <option key={i.id} value={i.id}>{itemNames(i, lang).primary} ({unitLabel(i.unit)})</option>)}</optgroup> : null;
          })}
        </select>
      )}
      <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder={mode === "donor" ? tr("Purpose / occasion (optional), e.g. for Annadanam") : tr("Note (optional)")} className={field} />
      {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <button type="submit" disabled={busy} className="rounded-md bg-brand px-6 py-2.5 text-base font-semibold text-white disabled:opacity-50" data-testid="mr-save">{ctx.trade ? tr("Save and add to stock") : tr("Save receipt & add to stock")}</button>
    </form>
  );
}

function autoExpiry(it: ItemDTO, from: string, tr: (t: string, v?: Vars) => string, locale: string) {
  return it.shelfLifeDays == null ? tr("doesn't expire") : tr("auto: {date}", { date: formatDay(addDays(from, it.shelfLifeDays), locale) });
}

function ReceiptDetail({ ctx, grn }: { ctx: Ctx; grn: GrnDTO }) {
  const { data, itemsById } = ctx;
  const i18n = useI18n();
  const { tr } = i18n;
  const supplier = data.suppliers.find((s) => s.id === grn.supplierId);
  const phone = grn.source === "donor" ? grn.donor?.phone : supplier?.phone;
  const btn = "rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm hover:bg-neutral-50";
  return (
    <div className="p-4">
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" onClick={() => whatsappText(receiptText(grn, data.org, supplier, itemsById, i18n, ctx.trade), phone ?? undefined)} className="rounded-md bg-[#25D366] px-4 py-2 font-semibold text-white" data-testid="mr-whatsapp">
          {grn.source === "donor" ? tr("WhatsApp thank-you to donor") : tr("WhatsApp to vendor")}
        </button>
        <a href={`/purchases/print/receipt/${grn.id}`} target="_blank" rel="noopener" className={btn}>{tr("🖨 Print")}</a>
      </div>
      <div className="rounded-lg shadow-sm"><ReceiptDoc grn={grn} org={data.org} supplier={supplier} items={itemsById} /></div>
    </div>
  );
}
