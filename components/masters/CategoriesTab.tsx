"use client";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { CategoryDTO } from "@/lib/types";
import { api, type Masters } from "./useMasters";

type Draft = { name: string; nameLocal: string };
const cell = "border-b border-neutral-100 px-2 py-1.5";
const input = "w-full rounded border border-neutral-300 px-2 py-1 text-sm";

export function CategoriesTab({ data, setData }: { data: Masters; setData: React.Dispatch<React.SetStateAction<Masters | null>> }) {
  const { t, langName } = useI18n();
  const [err, setErr] = useState<string | null>(null);
  const local = data.org.localLanguage;
  const counts = new Map<number, number>();
  for (const i of data.items) if (i.categoryId) counts.set(i.categoryId, (counts.get(i.categoryId) ?? 0) + 1);

  async function save(id: number | null, d: Draft) {
    setErr(null);
    try {
      const body = { name: d.name, nameLocal: d.nameLocal || null };
      const { category } = id
        ? await api<{ category: CategoryDTO }>(`/api/categories/${id}`, "PUT", body)
        : await api<{ category: CategoryDTO }>("/api/categories", "POST", { ...body, sortOrder: data.categories.length });
      setData((m) => m && { ...m, categories: id ? m.categories.map((c) => (c.id === id ? category : c)) : [...m.categories, category] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(c: CategoryDTO) {
    if (!window.confirm(t("confirmRemove", { name: c.name }))) return;
    try {
      await api(`/api/categories/${c.id}`, "DELETE");
      setData(
        (m) =>
          m && {
            ...m,
            categories: m.categories.filter((x) => x.id !== c.id),
            items: m.items.map((i) => (i.categoryId === c.id ? { ...i, categoryId: null } : i)),
          },
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-white p-4">
      {err && <p role="alert" data-testid="master-error" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <table className="w-full max-w-3xl border-separate border-spacing-0 text-sm" data-testid="categories-table">
        <thead className="text-left text-xs uppercase tracking-wide text-neutral-600">
          <tr>
            <th className="border-b border-neutral-200 px-2 py-2">{t("name")}</th>
            {local && <th className="border-b border-neutral-200 px-2 py-2">{t("nameLocal", { lang: langName(local) })}</th>}
            <th className="w-24 border-b border-neutral-200 px-2 py-2">{t("tabItems")}</th>
            <th className="w-40 border-b border-neutral-200 px-2 py-2" />
          </tr>
        </thead>
        <tbody>
          {data.categories.map((c) => (
            <CatRow key={c.id} initial={{ name: c.name, nameLocal: c.nameLocal ?? "" }} local={!!local} count={counts.get(c.id) ?? 0}
              onSave={(d) => save(c.id, d)} onRemove={() => void remove(c)} />
          ))}
          <CatRow key={`new-${data.categories.length}`} initial={{ name: "", nameLocal: "" }} local={!!local} isNew onSave={(d) => save(null, d)} />
        </tbody>
      </table>
    </div>
  );
}

function CatRow(p: { initial: Draft; local: boolean; count?: number; isNew?: boolean; onSave: (d: Draft) => Promise<void>; onRemove?: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState(p.initial);
  const dirty = d.name !== p.initial.name || d.nameLocal !== p.initial.nameLocal;
  const form = p.isNew ? "cat-new" : `cat-${p.initial.name}`;
  return (
    <tr className={p.isNew ? "bg-neutral-50" : ""}>
      <td className={cell}>
        <form id={form} onSubmit={(e) => { e.preventDefault(); if (d.name.trim()) void p.onSave(d); }} />
        <input form={form} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder={p.isNew ? t("newCategory") : ""}
          className={input} aria-label={t("name")} />
      </td>
      {p.local && (
        <td className={cell}>
          <input form={form} value={d.nameLocal} onChange={(e) => setD({ ...d, nameLocal: e.target.value })} className={input} aria-label={t("nameLocalPlain")} />
        </td>
      )}
      <td className={`${cell} tabular text-neutral-600`}>{p.isNew ? "" : p.count}</td>
      <td className={cell}>
        <div className="flex items-center gap-2">
          {(dirty || p.isNew) && (
            <button form={form} type="submit" disabled={!d.name.trim()} className="rounded bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-40">
              {p.isNew ? `+ ${t("newCategory")}` : t("save")}
            </button>
          )}
          {p.onRemove && (
            <button type="button" onClick={p.onRemove} className="text-xs text-red-600 hover:underline">{t("remove")}</button>
          )}
        </div>
      </td>
    </tr>
  );
}
