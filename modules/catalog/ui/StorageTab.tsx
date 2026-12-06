"use client";
import { useState } from "react";
import { errorText, sentForApproval, useI18n } from "@/modules/platform/client";
import type { StorageDTO } from "../types";
import { api, type Masters } from "./useMasters";

type Draft = { code: string; name: string; nameLocal: string; condition: string; active: boolean };
const blank: Draft = { code: "", name: "", nameLocal: "", condition: "", active: true };
const cell = "border-b border-neutral-100 px-2 py-1.5";
const input = "w-full rounded border border-neutral-300 px-2 py-1 text-sm disabled:bg-neutral-50";

/** Storage locations (Dry store, Cold room…): inline rows, each saves on its own. Deactivate, never delete. */
export function StorageTab({ data, setData, readOnly }: { data: Masters; setData: React.Dispatch<React.SetStateAction<Masters | null>>; readOnly: boolean }) {
  const { tr } = useI18n();
  const [err, setErr] = useState<string | null>(null);
  const counts = new Map<number, number>();
  for (const i of data.items) if (i.storageId) counts.set(i.storageId, (counts.get(i.storageId) ?? 0) + 1);

  async function save(id: number | null, d: Draft) {
    setErr(null);
    try {
      const body = { ...d, nameLocal: d.nameLocal || null, condition: d.condition || null };
      const { storage } = id
        ? await api<{ storage: StorageDTO }>(`/api/storages/${id}`, "PUT", body, `Update storage ${d.code}`)
        : await api<{ storage: StorageDTO }>("/api/storages", "POST", body, `Add storage ${d.code}`);
      setData((m) => m && { ...m, storages: id ? m.storages.map((x) => (x.id === id ? storage : x)) : [...m.storages, storage] });
    } catch (e) {
      if (!sentForApproval(e)) setErr(tr(errorText(e)));
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-white p-4">
      <p className="mb-3 max-w-3xl text-sm text-neutral-600">{tr("Where stock is kept and under what conditions. Each item has a default storage; stock lots remember where they were put.")}</p>
      {err && <p role="alert" data-testid="master-error" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <table className="w-full max-w-5xl border-separate border-spacing-0 text-sm" data-testid="storage-table">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-600">
          <tr>
            <th className="w-28 border-b border-neutral-200 px-2 py-2">{tr("Code")}</th>
            <th className="border-b border-neutral-200 px-2 py-2">{tr("Name")}</th>
            {data.org.localLanguage && <th className="border-b border-neutral-200 px-2 py-2">{tr("Local name")}</th>}
            <th className="border-b border-neutral-200 px-2 py-2">{tr("Condition")}</th>
            <th className="w-20 border-b border-neutral-200 px-2 py-2">{tr("Items")}</th>
            <th className="w-20 border-b border-neutral-200 px-2 py-2">{tr("Active")}</th>
            <th className="w-28 border-b border-neutral-200 px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {data.storages.map((st) => (
            <Row key={st.id} initial={{ code: st.code, name: st.name, nameLocal: st.nameLocal ?? "", condition: st.condition ?? "", active: st.active }}
              local={!!data.org.localLanguage} count={counts.get(st.id) ?? 0} readOnly={readOnly} onSave={(d) => save(st.id, d)} />
          ))}
          {!readOnly && <Row key={`new-${data.storages.length}`} initial={blank} local={!!data.org.localLanguage} isNew onSave={(d) => save(null, d)} />}
        </tbody>
      </table>
    </div>
  );
}

function Row(p: { initial: Draft; local: boolean; count?: number; isNew?: boolean; readOnly?: boolean; onSave: (d: Draft) => Promise<void> }) {
  const { tr } = useI18n();
  const [d, setD] = useState(p.initial);
  const dirty = JSON.stringify(d) !== JSON.stringify(p.initial);
  const form = p.isNew ? "storage-new" : `storage-${p.initial.code}`;
  return (
    <tr className={p.isNew ? "bg-neutral-50" : ""} data-testid={p.isNew ? "storage-new" : `storage-row-${p.initial.code}`}>
      <td className={cell}>
        <form id={form} onSubmit={(e) => { e.preventDefault(); if (d.code.trim() && d.name.trim()) void p.onSave(d); }} />
        <input form={form} value={d.code} disabled={p.readOnly} onChange={(e) => setD({ ...d, code: e.target.value.toUpperCase() })} placeholder={p.isNew ? "COLD2" : ""} className={`${input} font-mono`} aria-label={tr("Code")} maxLength={16} />
      </td>
      <td className={cell}><input form={form} value={d.name} disabled={p.readOnly} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={p.isNew ? tr("New storage location") : ""} className={input} aria-label={tr("Name")} /></td>
      {p.local && <td className={cell}><input form={form} value={d.nameLocal} disabled={p.readOnly} onChange={(e) => setD({ ...d, nameLocal: e.target.value })} className={input} aria-label={tr("Local name")} /></td>}
      <td className={cell}><input form={form} value={d.condition} disabled={p.readOnly} onChange={(e) => setD({ ...d, condition: e.target.value })} placeholder={tr("e.g. 2–8 °C")} className={input} aria-label={tr("Condition")} /></td>
      <td className={`${cell} tabular text-neutral-600`}>{p.isNew ? "" : p.count}</td>
      <td className={cell}><input form={form} type="checkbox" disabled={p.readOnly} checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} aria-label={tr("Active")} /></td>
      <td className={cell}>
        {!p.readOnly && (dirty || p.isNew) && (
          <button form={form} type="submit" disabled={!d.code.trim() || !d.name.trim()} className="rounded bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-40">
            {p.isNew ? tr("+ Add") : tr("Save")}
          </button>
        )}
      </td>
    </tr>
  );
}
