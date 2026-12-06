"use client";
import { useState } from "react";
import { useSession } from "@/modules/identity/client";
import { AuditLine, errorText, send, sentForApproval } from "@/modules/platform/client";
import type { ClientDTO } from "../types";

/** Client master: who owes us. Never deleted (dues refer to them) — deactivate instead. */
export function ClientsTab({ clients, reload }: { clients: ClientDTO[]; reload: () => Promise<void> }) {
  const { can } = useSession();
  const readOnly = !can("payments.edit");
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [q, setQ] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const shown = clients.filter((c) => (showInactive || c.active) && (!q || `${c.name} ${c.contactPerson ?? ""} ${c.phone ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  const current = typeof editing === "number" ? clients.find((c) => c.id === editing) : undefined;
  const cell = "border-b border-neutral-100 px-3 py-2";
  return (
    <div className="flex h-full min-h-0">
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 px-4 py-2 text-sm">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client, person or mobile…" className="w-72 rounded border border-neutral-300 px-2 py-1.5" />
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
          {!readOnly && <button type="button" onClick={() => setEditing("new")} className="ml-auto rounded bg-brand px-3 py-1.5 font-semibold text-white" data-testid="client-new">+ New client</button>}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" data-testid="clients-table">
            <thead className="sticky top-0 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
              <tr>{["Client", "Contact", "Mobile / WhatsApp", "Usual days to pay", "Status"].map((h) => <th key={h} className="border-b border-neutral-200 px-3 py-2">{h}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} onClick={() => setEditing(c.id)} className={`cursor-pointer ${editing === c.id ? "bg-orange-50" : "hover:bg-neutral-50"} ${c.active ? "" : "text-neutral-400"}`} data-testid={`client-row-${c.name}`}>
                  <td className={`${cell} font-medium`}>{c.name}{c.gstin && <div className="font-mono text-xs text-neutral-500">GSTIN {c.gstin}</div>}</td>
                  <td className={cell}>{c.contactPerson ?? "—"}</td>
                  <td className={cell}>{c.phone ?? <span className="text-amber-700">add number</span>}</td>
                  <td className={`${cell} tabular-nums`}>{c.creditDays} days</td>
                  <td className={cell}><span className={`rounded-full px-2 py-0.5 text-xs ${c.active ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-500"}`}>{c.active ? "Active" : "Inactive"}</span></td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-neutral-500">No clients yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {editing !== null && (
        <ClientForm key={String(editing)} client={current} readOnly={readOnly} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} />
      )}
    </div>
  );
}

function ClientForm({ client, readOnly, onClose, onSaved }: { client?: ClientDTO; readOnly: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({
    name: client?.name ?? "",
    contactPerson: client?.contactPerson ?? "",
    phone: client?.phone ?? "",
    email: client?.email ?? "",
    address: client?.address ?? "",
    gstin: client?.gstin ?? "",
    pan: client?.pan ?? "",
    creditDays: String(client?.creditDays ?? 30),
    notes: client?.notes ?? "",
    active: client?.active ?? true,
  });
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const days = Number(f.creditDays);
    if (!Number.isInteger(days) || days < 0 || days > 365) return setErr("Usual days to pay: a whole number from 0 to 365");
    const payload = { ...f, creditDays: days };
    try {
      if (client) await send(`/api/clients/${client.id}`, "PUT", payload, `Update client ${f.name}`);
      else await send("/api/clients", "POST", payload, `Add client ${f.name}`);
      await onSaved();
    } catch (e2) {
      if (sentForApproval(e2)) await onSaved();
      else setErr(errorText(e2));
    }
  }
  const field = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm disabled:bg-neutral-50";
  return (
    <aside className="w-[24rem] shrink-0 overflow-auto border-l border-neutral-200 bg-white">
      <form onSubmit={save} className="space-y-3 p-4" data-testid="client-form" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{client ? client.name : "New client"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-neutral-400">×</button>
        </div>
        <fieldset disabled={readOnly} className="space-y-3">
          <L label="Client / organisation name *"><input autoFocus required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} name="name" /></L>
          <div className="grid grid-cols-2 gap-2">
            <L label="Contact person"><input value={f.contactPerson} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} className={field} /></L>
            <L label="Mobile / WhatsApp"><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className={field} name="phone" placeholder="98xxxxxxxx" /></L>
          </div>
          <L label="Email"><input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} type="email" className={field} /></L>
          <L label="Address"><textarea value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} rows={2} className={field} /></L>
          <div className="grid grid-cols-2 gap-2">
            <L label="GSTIN (optional)"><input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} className={`${field} font-mono`} /></L>
            <L label="PAN (optional)"><input value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} maxLength={10} className={`${field} font-mono`} /></L>
          </div>
          <L label="Usual days to pay"><input value={f.creditDays} onChange={(e) => setF({ ...f, creditDays: e.target.value.replace(/\D/g, "") })} inputMode="numeric" className={field} name="creditDays" /></L>
          <L label="Notes"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={field} /></L>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
        </fieldset>
        {client && <AuditLine className="block text-xs text-neutral-500" updatedBy={client.updatedBy} updatedAt={client.updatedAt} />}
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
        {!readOnly && (
          <div className="flex gap-2 pt-1">
            <button type="submit" className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white" data-testid="client-save">Save</button>
            <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-3 py-1.5 text-sm">Cancel</button>
          </div>
        )}
      </form>
    </aside>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-neutral-600">{label}</span>
      {children}
    </label>
  );
}
