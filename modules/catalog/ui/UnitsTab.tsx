"use client";
import { useState } from "react";
import { errorText, sentForApproval, useI18n } from "@/modules/platform/client";
import type { UnitDTO } from "../types";
import { api, type Masters } from "./useMasters";

type Draft = { code: string; name: string; nameLocal: string; allowDecimal: boolean; active: boolean };
const blank: Draft = { code: "", name: "", nameLocal: "", allowDecimal: false, active: true };
const cell = "border-b border-neutral-100 px-2 py-1.5";
const input = "w-full rounded border border-neutral-300 px-2 py-1 text-sm";

/** Units of measure: inline-editable rows; each row saves on its own. */
export function UnitsTab({ data, setData, readOnly }: { data: Masters; setData: React.Dispatch<React.SetStateAction<Masters | null>>; readOnly: boolean }) {
  const { t, tr, langName } = useI18n();
  const [err, setErr] = useState<string | null>(null);
  const local = data.org.localLanguage;

  async function save(id: number | null, d: Draft): Promise<boolean> {
    setErr(null);
    try {
      const body = { ...d, nameLocal: d.nameLocal || null };
      const { unit } = id
        ? await api<{ unit: UnitDTO }>(`/api/units/${id}`, "PUT", body)
        : await api<{ unit: UnitDTO }>("/api/units", "POST", body);
      setData((m) => {
        if (!m) return m;
        const units = id ? m.units.map((u) => (u.id === id ? unit : u)) : [...m.units, unit];
        // items carry their unit's code/decimal flag
        const items = m.items.map((i) => (i.unitId === unit.id ? { ...i, unit: unit.code, allowDecimal: unit.allowDecimal } : i));
        return { ...m, units, items };
      });
      return true;
    } catch (e) {
      if (sentForApproval(e)) return true;
      setErr(tr(errorText(e)));
      return false;
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-white p-4">
      {err && <p role="alert" data-testid="master-error" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <table className="w-full max-w-4xl border-separate border-spacing-0 text-sm" data-testid="units-table">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-600">
          <tr>
            <th className="w-28 border-b border-neutral-200 px-2 py-2">{t("code")}</th>
            <th className="border-b border-neutral-200 px-2 py-2">{t("name")}</th>
            {local && <th className="border-b border-neutral-200 px-2 py-2">{t("nameLocal", { lang: langName(local) })}</th>}
            <th className="w-32 border-b border-neutral-200 px-2 py-2">{t("decimals")}</th>
            <th className="w-24 border-b border-neutral-200 px-2 py-2">{t("active")}</th>
            <th className="w-24 border-b border-neutral-200 px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {data.units.map((u) => (
            <UnitRow key={u.id} initial={{ ...u, nameLocal: u.nameLocal ?? "" }} local={!!local} onSave={(d) => save(u.id, d)} />
          ))}
          {!readOnly && <UnitRow key={`new-${data.units.length}`} initial={blank} local={!!local} isNew onSave={(d) => save(null, d)} />}
        </tbody>
      </table>
    </div>
  );
}

function UnitRow({ initial, local, isNew, onSave }: { initial: Draft; local: boolean; isNew?: boolean; onSave: (d: Draft) => Promise<boolean> }) {
  const { t, tr } = useI18n();
  const [d, setD] = useState<Draft>(initial);
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!d.code.trim() || !d.name.trim()) return;
    await onSave(d);
  };
  const form = isNew ? "unit-new" : `unit-${initial.code}`;
  return (
    <tr className={isNew ? "bg-neutral-50" : ""} data-testid={isNew ? "unit-new" : `unit-row-${initial.code}`}>
      <td className={cell}>
        <form id={form} onSubmit={submit} />
        <input form={form} value={d.code} onChange={(e) => setD({ ...d, code: e.target.value.toLowerCase() })}
          placeholder={isNew ? tr("box") : ""} className={`${input} font-mono`} maxLength={16} aria-label={t("code")} />
      </td>
      <td className={cell}>
        <input form={form} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })}
          placeholder={isNew ? t("newUnit") : ""} className={input} aria-label={t("name")} />
      </td>
      {local && (
        <td className={cell}>
          <input form={form} value={d.nameLocal} onChange={(e) => setD({ ...d, nameLocal: e.target.value })} className={input} aria-label={t("nameLocalPlain")} />
        </td>
      )}
      <td className={cell}>
        <label className="flex items-center gap-1.5">
          <input form={form} type="checkbox" checked={d.allowDecimal} onChange={(e) => setD({ ...d, allowDecimal: e.target.checked })} />
          <span className="text-xs text-neutral-600">{d.allowDecimal ? "0.00" : "0"}</span>
        </label>
      </td>
      <td className={cell}>
        <input form={form} type="checkbox" checked={d.active} onChange={(e) => setD({ ...d, active: e.target.checked })} aria-label={t("active")} />
      </td>
      <td className={cell}>
        {(dirty || isNew) && (
          <button form={form} type="submit" disabled={!d.code.trim() || !d.name.trim()}
            className="rounded bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-40">
            {isNew ? `+ ${t("newUnit")}` : t("save")}
          </button>
        )}
      </td>
    </tr>
  );
}
