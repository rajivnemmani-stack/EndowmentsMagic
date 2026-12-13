"use client";
import { AuditLine, errorText, inputClass, itemNames, Labeled, msg, send, sentForApproval, useI18n } from "@/modules/platform/client";
import { useState } from "react";
import { useBusiness, useSession } from "@/modules/identity/client";
import type { SupplierDTO } from "../types";

/** Vendor master: who we buy from. Never deleted (receipts and orders refer to them) — deactivate instead. */
/** What the vendor list needs: the vendors, and which items each one usually supplies. */
interface VendorsData {
  data: { suppliers: SupplierDTO[]; items: { id: number; name: string; nameLocal?: string | null; preferredSupplierId: number | null }[] };
  reload: () => Promise<void>;
}

export function VendorsTab({ ctx }: { ctx: VendorsData }) {
  const { data, reload } = ctx;
  const { tr, lang } = useI18n();
  const { can } = useSession();
  const { w } = useBusiness();
  const readOnly = !can("purchases.edit");
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const supplies = (id: number) => data.items.filter((i) => i.preferredSupplierId === id);
  const shown = data.suppliers.filter((s) => (showInactive || s.active) && (!q || `${s.name} ${s.contactPerson ?? ""} ${s.phone ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  const current = typeof editing === "number" ? data.suppliers.find((s) => s.id === editing) : undefined;

  return (
    <div className="flex h-full min-h-0">
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 px-4 py-2 text-sm">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search vendor, person or mobile…")} className="w-72 rounded border border-neutral-300 px-2 py-1.5" />
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> {tr("Show inactive")}</label>
          {!readOnly && <button type="button" onClick={() => setEditing("new")} className="ml-auto rounded bg-brand px-3 py-1.5 font-semibold text-white" data-testid="vendor-new">{tr("+ New vendor")}</button>}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" data-testid="vendors-table">
            <thead className="sticky top-0 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
              <tr>{[msg("Vendor"), msg("Contact"), msg("Mobile / WhatsApp"), msg("Usually supplies"), msg("Status")].map((h, i) => <th key={h} className={`border-b border-neutral-200 px-3 py-2 ${i === 1 || i === 3 ? "hidden sm:table-cell" : ""}`}>{tr(h)}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((s) => {
                const sup = supplies(s.id);
                return (
                  <tr key={s.id} onClick={() => setEditing(s.id)} className={`cursor-pointer ${editing === s.id ? "bg-orange-50" : "hover:bg-neutral-50"} ${s.active ? "" : "text-neutral-400"}`} data-testid={`vendor-row-${s.name}`}>
                    <td className="border-b border-neutral-100 px-3 py-2 font-medium">{s.name}{s.gstin && <div className="font-mono text-xs text-neutral-500">GSTIN {s.gstin}</div>}</td>
                    <td className="hidden border-b border-neutral-100 px-3 py-2 sm:table-cell">{s.contactPerson ?? "—"}</td>
                    <td className="border-b border-neutral-100 px-3 py-2">{s.phone ?? <span className="text-amber-700">{tr("add number")}</span>}</td>
                    <td className="hidden border-b border-neutral-100 px-3 py-2 text-neutral-600 sm:table-cell">{sup.length ? `${sup.slice(0, 3).map((i) => itemNames({ name: i.name, nameLocal: i.nameLocal ?? null }, lang).primary).join(", ")}${sup.length > 3 ? ` +${sup.length - 3}` : ""}` : "—"}</td>
                    <td className="border-b border-neutral-100 px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs ${s.active ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-500"}`}>{s.active ? tr("Active") : tr("Inactive")}</span></td>
                  </tr>
                );
              })}
              {shown.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-neutral-500">{tr("No vendors yet.")}</td></tr>}
            </tbody>
          </table>
          <p className="px-4 py-3 text-xs text-neutral-500">{w("vendorsNote")}</p>
        </div>
      </section>
      {editing !== null && (
        <VendorForm key={String(editing)} vendor={current} readOnly={readOnly} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} />
      )}
    </div>
  );
}

function VendorForm({ vendor, readOnly, onClose, onSaved }: { vendor?: SupplierDTO; readOnly: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const { tr } = useI18n();
  const [f, setF] = useState({
    name: vendor?.name ?? "",
    contactPerson: vendor?.contactPerson ?? "",
    phone: vendor?.phone ?? "",
    email: vendor?.email ?? "",
    address: vendor?.address ?? "",
    gstin: vendor?.gstin ?? "",
    notes: vendor?.notes ?? "",
    active: vendor?.active ?? true,
  });
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      if (vendor) await send(`/api/suppliers/${vendor.id}`, "PUT", f, `Update vendor ${f.name}`);
      else await send("/api/suppliers", "POST", f, `Add vendor ${f.name}`);
      await onSaved();
    } catch (e2) {
      if (sentForApproval(e2)) await onSaved();
      else setErr(tr(errorText(e2)));
    }
  }
  const field = `${inputClass} disabled:bg-neutral-50`;
  return (
    <aside className="fixed inset-0 z-30 overflow-auto bg-white sm:static sm:inset-auto sm:z-auto sm:w-[24rem] sm:shrink-0 sm:border-l sm:border-neutral-200">
      <form onSubmit={save} className="space-y-3 p-4" data-testid="vendor-form" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{vendor ? vendor.name : tr("New vendor")}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Close")} className="text-neutral-400">×</button>
        </div>
        <fieldset disabled={readOnly} className="space-y-3">
          <Labeled label={tr("Vendor / shop name *")}><input autoFocus required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} name="name" /></Labeled>
          <div className="grid grid-cols-2 gap-2">
            <Labeled label={tr("Contact person")}><input value={f.contactPerson} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} className={field} /></Labeled>
            <Labeled label={tr("Mobile / WhatsApp")}><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className={field} name="phone" placeholder="98xxxxxxxx" /></Labeled>
          </div>
          <Labeled label={tr("Email")}><input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} type="email" className={field} /></Labeled>
          <Labeled label={tr("Address")}><textarea value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} rows={2} className={field} /></Labeled>
          <Labeled label={tr("GSTIN (optional)")}><input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} className={`${field} font-mono`} /></Labeled>
          <Labeled label={tr("Notes")}><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={field} placeholder={tr("e.g. delivers on Mondays")} /></Labeled>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {tr("Active")}</label>
        </fieldset>
        {vendor && <AuditLine className="block text-xs text-neutral-500" updatedBy={vendor.updatedBy} updatedAt={vendor.updatedAt} />}
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
        {!readOnly && (
          <div className="flex gap-2 pt-1">
            <button type="submit" className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white" data-testid="vendor-save">{tr("Save")}</button>
            <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-3 py-1.5 text-sm">{tr("Cancel")}</button>
          </div>
        )}
      </form>
    </aside>
  );
}
