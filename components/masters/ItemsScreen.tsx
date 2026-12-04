"use client";
import { useMemo, useRef, useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { itemNames, useI18n } from "@/lib/i18n";
import type { CategoryDTO, ItemDTO, UnitDTO } from "@/lib/types";
import { CategoriesTab } from "./CategoriesTab";
import { UnitsTab } from "./UnitsTab";
import { api, useMasters, type Masters } from "./useMasters";

type Tab = "items" | "units" | "categories";

export function ItemsScreen() {
  const { t } = useI18n();
  const { data, setData, error } = useMasters();
  const [tab, setTab] = useState<Tab>("items");

  if (error) return <div role="alert" className="p-8 text-red-700">Could not load: {error}</div>;

  return (
    <div className="flex h-dvh flex-col bg-neutral-50">
      <AppHeader org={data?.org ?? null} title={t("itemsTitle")} />
      <div className="flex items-end gap-1 border-b border-neutral-200 bg-white px-4 pt-2" role="tablist">
        {(["items", "units", "categories"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${tab === k ? "border-neutral-200 border-b-white bg-white font-semibold" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>
            {t(k === "items" ? "tabItems" : k === "units" ? "tabUnits" : "tabCategories")}
          </button>
        ))}
      </div>
      {!data ? (
        <div className="flex-1 animate-pulse" />
      ) : tab === "items" ? (
        <ItemsTab data={data} setData={setData} />
      ) : tab === "units" ? (
        <UnitsTab data={data} setData={setData} />
      ) : (
        <CategoriesTab data={data} setData={setData} />
      )}
    </div>
  );
}

type SetData = React.Dispatch<React.SetStateAction<Masters | null>>;

function ItemsTab({ data, setData }: { data: Masters; setData: SetData }) {
  const { t, lang, unitLabel } = useI18n();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<number | "all">("all");
  const [showInactive, setShowInactive] = useState(false);
  /** null = closed, "new" = creating, number = editing that item */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const catById = useMemo(() => new Map(data.categories.map((c) => [c.id, c])), [data.categories]);
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.items.filter(
      (i) =>
        (showInactive || i.active) &&
        (cat === "all" || i.categoryId === cat) &&
        (!needle ||
          i.name.toLowerCase().includes(needle) ||
          (i.nameLocal ?? "").includes(q.trim()) ||
          (i.code ?? "").toLowerCase().includes(needle)),
    );
  }, [data.items, q, cat, showInactive]);
  const filtered = q.trim() !== "" || cat !== "all";
  const activeCount = data.items.filter((i) => i.active).length;

  async function move(id: number, dir: -1 | 1) {
    // swap with the neighbour the user can see (hidden inactive items keep their place)
    const v = visible.findIndex((i) => i.id === id);
    const other = visible[v + dir];
    if (!other) return;
    const ids = data.items.map((i) => i.id);
    const at = ids.indexOf(id);
    const to = ids.indexOf(other.id);
    [ids[at], ids[to]] = [ids[to], ids[at]];
    const byId = new Map(data.items.map((i) => [i.id, i]));
    setData({ ...data, items: ids.map((x, k) => ({ ...byId.get(x)!, sortOrder: k })) });
    try {
      await api("/api/items/reorder", "POST", { ids });
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  }

  const onSaved = (item: ItemDTO, isNew: boolean) => {
    setData((d) =>
      d && {
        ...d,
        items: isNew ? [...d.items, item] : d.items.map((i) => (i.id === item.id ? item : i)),
      },
    );
    setMsg(`${t("saved")}: ${item.name}`);
    setEditing(isNew ? "new" : null); // keep the form open for fast entry of the next item
  };
  const onRemoved = (id: number) => {
    setData((d) => d && { ...d, items: d.items.filter((i) => i.id !== id) });
    setEditing(null);
  };

  const current = typeof editing === "number" ? data.items.find((i) => i.id === editing) : undefined;

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 px-4 py-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchItems")}
            data-testid="item-search"
            className="w-64 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
          <select value={cat} onChange={(e) => setCat(e.target.value === "all" ? "all" : Number(e.target.value))}
            className="rounded border border-neutral-300 px-2 py-1.5 text-sm" aria-label={t("category")}>
            <option value="all">{t("allCategories")}</option>
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>{lang !== "en" && c.nameLocal ? c.nameLocal : c.name}</option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-sm text-neutral-700">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            {t("showInactive")}
          </label>
          <span className="text-xs text-neutral-500">{t("itemsCount", { n: data.items.length, a: activeCount })}</span>
          <button type="button" onClick={() => setEditing("new")} data-testid="new-item"
            className="ml-auto rounded bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">
            + {t("newItem")}
          </button>
        </div>
        {msg && (
          <div role="status" className="flex items-center justify-between border-b border-emerald-100 bg-emerald-50 px-4 py-1.5 text-sm text-emerald-900">
            {msg}
            <button type="button" onClick={() => setMsg(null)} aria-label="Dismiss" className="text-emerald-700">×</button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" data-testid="items-table">
            <thead className="sticky top-0 z-10 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
              <tr>
                <th className="w-20 border-b border-neutral-200 px-3 py-2" title={t("orderHint")}>{t("order")}</th>
                <th className="w-28 border-b border-neutral-200 px-3 py-2">{t("code")}</th>
                <th className="border-b border-neutral-200 px-3 py-2">{t("tabItems")}</th>
                <th className="border-b border-neutral-200 px-3 py-2">{t("category")}</th>
                <th className="w-24 border-b border-neutral-200 px-3 py-2">{t("unit")}</th>
                <th className="w-28 border-b border-neutral-200 px-3 py-2">{t("status")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3 py-10 text-center text-neutral-500">
                    {data.items.length === 0 ? t("noItems") : t("noMatches")}
                  </td>
                </tr>
              )}
              {visible.map((it, k) => {
                const n = itemNames(it, lang);
                const c = it.categoryId ? catById.get(it.categoryId) : undefined;
                const selected = editing === it.id;
                return (
                  <tr key={it.id} data-testid={`item-row-${it.name}`} onClick={() => setEditing(it.id)}
                    className={`cursor-pointer ${selected ? "bg-orange-50" : "hover:bg-neutral-50"} ${it.active ? "" : "text-neutral-400"}`}>
                    <td className="border-b border-neutral-100 px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-0.5">
                        <span className="tabular w-6 text-right text-neutral-500">{k + 1}</span>
                        <button type="button" disabled={filtered || k === 0} onClick={() => void move(it.id, -1)}
                          aria-label={`${t("moveUp")} ${it.name}`} title={t("moveUp")}
                          className="rounded px-1 text-neutral-500 hover:bg-neutral-200 disabled:opacity-20">↑</button>
                        <button type="button" disabled={filtered || k === visible.length - 1} onClick={() => void move(it.id, 1)}
                          aria-label={`${t("moveDown")} ${it.name}`} title={t("moveDown")}
                          className="rounded px-1 text-neutral-500 hover:bg-neutral-200 disabled:opacity-20">↓</button>
                      </div>
                    </td>
                    <td className="border-b border-neutral-100 px-3 py-1.5 font-mono text-xs">{it.code ?? ""}</td>
                    <td className="border-b border-neutral-100 px-3 py-1.5">
                      <span className="font-medium">{n.primary}</span>
                      {n.secondary && <span className="ml-2 text-xs text-neutral-500">{n.secondary}</span>}
                    </td>
                    <td className="border-b border-neutral-100 px-3 py-1.5 text-neutral-600">
                      {c ? (lang !== "en" && c.nameLocal ? c.nameLocal : c.name) : "—"}
                    </td>
                    <td className="border-b border-neutral-100 px-3 py-1.5 text-neutral-600">{unitLabel(it.unit)}</td>
                    <td className="border-b border-neutral-100 px-3 py-1.5">
                      <span className={`rounded-full px-2 py-0.5 text-xs ${it.active ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-500"}`}>
                        {it.active ? t("active") : t("inactive")}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="px-4 py-3 text-xs text-neutral-500">{t("orderHint")} {t("inactiveHint")}</p>
        </div>
      </section>

      {editing !== null && (
        <ItemForm
          key={editing === "new" ? `new-${data.items.length}` : editing}
          item={current}
          units={data.units}
          categories={data.categories}
          localLanguage={data.org.localLanguage}
          defaultCategoryId={cat === "all" ? null : cat}
          onSaved={onSaved}
          onRemoved={onRemoved}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function ItemForm(props: {
  item?: ItemDTO;
  units: UnitDTO[];
  categories: CategoryDTO[];
  localLanguage: string | null;
  defaultCategoryId: number | null;
  onSaved: (item: ItemDTO, isNew: boolean) => void;
  onRemoved: (id: number) => void;
  onClose: () => void;
}) {
  const { item, units, categories, localLanguage } = props;
  const { t, langName } = useI18n();
  const activeUnits = units.filter((u) => u.active || u.id === item?.unitId);
  const [f, setF] = useState({
    name: item?.name ?? "",
    nameLocal: item?.nameLocal ?? "",
    code: item?.code ?? "",
    categoryId: item ? item.categoryId : (props.defaultCategoryId ?? categories[0]?.id ?? null),
    unitId: item?.unitId ?? activeUnits[0]?.id ?? 0,
    active: item?.active ?? true,
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const unit = units.find((u) => u.id === f.unitId);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) {
      setErr(`${t("name")}: ${t("required")}`);
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const payload = { ...f, nameLocal: f.nameLocal || null, code: f.code || null };
      const { item: saved } = item
        ? await api<{ item: ItemDTO }>(`/api/items/${item.id}`, "PUT", { ...payload, sortOrder: item.sortOrder })
        : await api<{ item: ItemDTO }>("/api/items", "POST", payload);
      props.onSaved(saved, !item);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!item || !window.confirm(t("confirmRemove", { name: item.name }))) return;
    try {
      await api(`/api/items/${item.id}`, "DELETE");
      props.onRemoved(item.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }

  const field = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none";
  return (
    <aside className="w-[24rem] shrink-0 overflow-auto border-l border-neutral-200 bg-white" aria-label={item ? t("editItem") : t("newItem")}>
      <form onSubmit={save} onKeyDown={(e) => e.key === "Escape" && props.onClose()} className="space-y-4 p-4" data-testid="item-form">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{item ? t("editItem") : t("newItem")}</h2>
          <button type="button" onClick={props.onClose} aria-label="Close" className="text-neutral-400 hover:text-neutral-700">×</button>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{t("name")} *</span>
          <input ref={nameRef} autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={field} name="name" maxLength={120} />
        </label>
        {localLanguage && (
          <label className="block text-sm">
            <span className="mb-1 block text-neutral-600">{t("nameLocal", { lang: langName(localLanguage) })}</span>
            <input value={f.nameLocal} onChange={(e) => setF({ ...f, nameLocal: e.target.value })} className={field} name="nameLocal" maxLength={120} lang={localLanguage} />
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            <span className="mb-1 block text-neutral-600">{t("unit")} *</span>
            <select value={f.unitId} onChange={(e) => setF({ ...f, unitId: Number(e.target.value) })} className={field} name="unit">
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>{u.code} — {u.name}</option>
              ))}
            </select>
            {unit && <span className="mt-1 block text-xs text-neutral-500">{unit.allowDecimal ? t("allowDecimal") : t("wholeOnly")}</span>}
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-neutral-600">{t("code")}</span>
            <input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} className={`${field} font-mono`} name="code" maxLength={32} placeholder="LAD-01" />
          </label>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block text-neutral-600">{t("category")}</span>
          <select value={f.categoryId ?? ""} onChange={(e) => setF({ ...f, categoryId: e.target.value ? Number(e.target.value) : null })} className={field} name="category">
            <option value="">{t("none")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} name="active" />
          {t("active")}
          <span className="text-xs text-neutral-500">— {t("inactiveHint")}</span>
        </label>
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
        <div className="flex items-center gap-2 pt-2">
          <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">
            {t("save")}
          </button>
          <button type="button" onClick={props.onClose} className="rounded border border-neutral-300 px-3 py-1.5 text-sm">{t("cancel")}</button>
          {item && (
            <button type="button" onClick={() => void remove()} className="ml-auto text-sm text-red-600 hover:underline">{t("remove")}</button>
          )}
        </div>
      </form>
    </aside>
  );
}
