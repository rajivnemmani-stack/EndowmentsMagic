"use client";
import { useState } from "react";
import { useSession } from "@/modules/identity/client";
import { AuditLine, errorText, inputClass, Labeled, msg, send, sentForApproval, useI18n } from "@/modules/platform/client";
import type { ClientDTO, ClientGroupDTO } from "../types";

/** Client master: who owes us. Never deleted (dues refer to them) — deactivate instead. */
export function ClientsTab({ clients, reload }: { clients: ClientDTO[]; reload: () => Promise<void> }) {
  const { tr } = useI18n();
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
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search client, person or mobile…")} className="w-72 rounded border border-neutral-300 px-2 py-1.5" />
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> {tr("Show inactive")}</label>
          {!readOnly && <button type="button" onClick={() => setEditing("new")} className="ml-auto rounded bg-brand px-3 py-1.5 font-semibold text-white" data-testid="client-new">{tr("+ New client")}</button>}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" data-testid="clients-table">
            <thead className="sticky top-0 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
              <tr>{[msg("Client"), msg("Contact"), msg("Mobile / WhatsApp"), msg("Usual days to pay"), msg("Status")].map((h) => <th key={h} className="border-b border-neutral-200 px-3 py-2">{tr(h)}</th>)}</tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id} onClick={() => setEditing(c.id)} className={`cursor-pointer ${editing === c.id ? "bg-orange-50" : "hover:bg-neutral-50"} ${c.active ? "" : "text-neutral-400"}`} data-testid={`client-row-${c.name}`}>
                  <td className={`${cell} font-medium`}>{c.name}{c.gstin && <div className="font-mono text-xs text-neutral-500">GSTIN {c.gstin}</div>}</td>
                  <td className={cell}>{c.contactPerson ?? "—"}</td>
                  <td className={cell}>{c.phone ?? <span className="text-amber-700">{tr("add number")}</span>}</td>
                  <td className={`${cell} tabular-nums`}>{tr("{n} days", { n: c.creditDays })}</td>
                  <td className={cell}><span className={`rounded-full px-2 py-0.5 text-xs ${c.active ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-500"}`}>{c.active ? tr("Active") : tr("Inactive")}</span></td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-neutral-500">{tr("No clients yet.")}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
      {editing !== null && (
        <aside className="w-[24rem] shrink-0 overflow-auto border-l border-neutral-200 bg-white">
          <ClientForm key={String(editing)} client={current} readOnly={readOnly} onClose={() => setEditing(null)} onSaved={async () => { await reload(); setEditing(null); }} />
        </aside>
      )}
    </div>
  );
}

/**
 * Add or change a client. `groups` (trade businesses) adds the price group, reseller and WhatsApp
 * fields; without it those keep their saved values. `title` false = the caller shows its own heading.
 */
export function ClientForm({ client, readOnly, groups, title = true, onClose, onSaved }: {
  client?: ClientDTO;
  readOnly: boolean;
  groups?: ClientGroupDTO[];
  title?: boolean;
  onClose: () => void;
  onSaved: (saved: ClientDTO | null) => Promise<void>;
}) {
  const { tr } = useI18n();
  const trade = groups !== undefined;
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
    groupId: client?.groupId ?? null,
    isReseller: client?.isReseller ?? false,
    whatsappOptIn: client?.whatsappOptIn ?? trade,
    remindersOff: client?.remindersOff ?? false,
  });
  const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const days = Number(f.creditDays);
    if (!Number.isInteger(days) || days < 0 || days > 365) return setErr(tr("Usual days to pay: a whole number from 0 to 365"));
    const payload = { ...f, creditDays: days };
    try {
      const r = client
        ? await send<{ client: ClientDTO }>(`/api/clients/${client.id}`, "PUT", payload, `Update client ${f.name}`)
        : await send<{ client: ClientDTO }>("/api/clients", "POST", payload, `Add client ${f.name}`);
      await onSaved(r?.client ?? null);
    } catch (e2) {
      if (sentForApproval(e2)) await onSaved(null);
      else setErr(tr(errorText(e2)));
    }
  }
  const field = `${inputClass} disabled:bg-neutral-50`;
  return (
    <form onSubmit={save} className="space-y-3 p-4" data-testid="client-form" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      {title && (
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{client ? client.name : tr("New client")}</h2>
          <button type="button" onClick={onClose} aria-label={tr("Close")} className="text-neutral-400">×</button>
        </div>
      )}
      <fieldset disabled={readOnly} className="space-y-3">
        <Labeled label={trade ? tr("Customer / shop name *") : tr("Client / organisation name *")}><input autoFocus required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} name="name" /></Labeled>
        <div className="grid grid-cols-2 gap-2">
          <Labeled label={tr("Contact person")}><input value={f.contactPerson} onChange={(e) => setF({ ...f, contactPerson: e.target.value })} className={field} /></Labeled>
          <Labeled label={tr("Mobile / WhatsApp")}><input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" className={field} name="phone" placeholder="98xxxxxxxx" /></Labeled>
        </div>
        <Labeled label={tr("Email")}><input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} type="email" className={field} /></Labeled>
        <Labeled label={tr("Address")}><textarea value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} rows={2} className={field} /></Labeled>
        <div className="grid grid-cols-2 gap-2">
          <Labeled label={tr("GSTIN (optional)")}><input value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} maxLength={15} className={`${field} font-mono`} /></Labeled>
          <Labeled label={tr("PAN (optional)")}><input value={f.pan} onChange={(e) => setF({ ...f, pan: e.target.value.toUpperCase() })} maxLength={10} className={`${field} font-mono`} /></Labeled>
        </div>
        <Labeled label={tr("Usual days to pay")}><input value={f.creditDays} onChange={(e) => setF({ ...f, creditDays: e.target.value.replace(/\D/g, "") })} inputMode="numeric" className={field} name="creditDays" /></Labeled>
        {trade && (
          <>
            <Labeled label={tr("Price group")}>
              <select value={f.groupId ?? ""} onChange={(e) => setF({ ...f, groupId: e.target.value ? Number(e.target.value) : null })} className={field} name="groupId">
                <option value="">{tr("Standard prices")}</option>
                {groups.filter((g) => g.active || g.id === f.groupId).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Labeled>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" name="isReseller" checked={f.isReseller} onChange={(e) => setF({ ...f, isReseller: e.target.checked })} /> <span>{tr("Reseller (sells our goods on to others)")}</span></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" name="whatsappOptIn" checked={f.whatsappOptIn} onChange={(e) => setF({ ...f, whatsappOptIn: e.target.checked })} /> <span>{tr("Send bills and reminders on WhatsApp")}</span></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" name="remindersOff" checked={f.remindersOff} onChange={(e) => setF({ ...f, remindersOff: e.target.checked })} /> <span>{tr("Stop payment reminders")}<span className="block text-xs text-neutral-500">{tr("Your choice: the customer can't switch reminders off.")}</span></span></label>
          </>
        )}
        <Labeled label={tr("Notes")}><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={field} /></Labeled>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {tr("Active")}</label>
      </fieldset>
      {client && <AuditLine className="block text-xs text-neutral-500" updatedBy={client.updatedBy} updatedAt={client.updatedAt} />}
      {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
      {!readOnly && (
        <div className="flex gap-2 pt-1">
          <button type="submit" className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white" data-testid="client-save">{tr("Save")}</button>
          <button type="button" onClick={onClose} className="rounded border border-neutral-300 px-3 py-1.5 text-sm">{tr("Cancel")}</button>
        </div>
      )}
    </form>
  );
}
