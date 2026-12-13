"use client";
import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { AuditLine, errorText, itemNames, sentForApproval, useI18n, type Vars } from "@/modules/platform/client";
import { RequirePermission, useBusiness, useSession } from "@/modules/identity/client";
import type { CategoryDTO, ItemDTO, ItemType, StorageDTO, UnitDTO } from "../types";
import type { SupplierDTO } from "@/modules/parties/client";
import { CategoriesTab } from "./CategoriesTab";
import { StorageTab } from "./StorageTab";
import { UnitsTab } from "./UnitsTab";
import { ProductsTab } from "./ProductsTab";
import { productKey } from "../size";
import { api, useMasters, type Masters } from "./useMasters";

import { SECTIONS, TRADE_SECTIONS, type Section } from "./sections";

/** Sections owned by other modules (e.g. prices), plugged in by the app — open for extension. */
export type MasterPanels = Partial<Record<Section, (data: Masters) => ReactNode>>;

export function MastersScreen({ section, panels }: { section: Section; panels?: MasterPanels }) {
  return (
    <RequirePermission permission="masters.view">
      <MastersBody section={section} panels={panels} />
    </RequirePermission>
  );
}

function MastersBody({ section, panels }: { section: Section; panels?: MasterPanels }) {
  const { data, setData, error } = useMasters();
  const { can } = useSession();
  const { tr } = useI18n();
  const { kind, w } = useBusiness();
  const readOnly = !can("masters.edit");
  const s = SECTIONS[section];
  // a trader keeps just what he sells and its prices; materials, units and storage are a temple's
  const sections = (Object.keys(SECTIONS) as Section[]).filter((k) => kind === "temple" || TRADE_SECTIONS.includes(k));
  const label = (k: Section) => (k === "finished-goods" ? w("productsTab") : tr(SECTIONS[k].label));
  // a trader counts products, not each of their sizes
  const count = (list: { baseName: string; itemType: string }[]) => (kind === "trade" ? new Set(list.map((i) => (i.itemType === "finished_good" ? productKey(i.baseName) : i.baseName))).size : list.length);
  if (error) return <div role="alert" className="p-8 text-red-700">{tr("Could not load: {error}", { error: tr(error) })}</div>;
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-neutral-50">
      <nav className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-neutral-200 bg-white px-4 py-2 text-sm" aria-label={tr("Masters")}>
        {sections.map((k) => (
          <span key={k} className="flex shrink-0 items-center">
            {k === "units" && <span className="mx-2 h-5 w-px bg-neutral-200" aria-hidden />}
            <Link href={`/masters/${k}`} aria-current={k === section ? "page" : undefined}
              className={`whitespace-nowrap rounded-full px-3 py-1 ${k === section ? "bg-brand font-semibold text-white" : "text-neutral-700 hover:bg-neutral-100"}`}>
              {label(k)}
              {data && SECTIONS[k].itemType && <span className="ml-1 opacity-70">{count(data.items.filter((it) => it.itemType === SECTIONS[k].itemType && it.active))}</span>}
            </Link>
          </span>
        ))}
        {readOnly && <span className="ml-auto text-xs text-neutral-500">{tr("View only — your role can't change master data")}</span>}
      </nav>
      {!data ? (
        <div className="flex-1 animate-pulse" />
      ) : s.itemType ? (
        <ItemMaster key={section} data={data} setData={setData} itemType={s.itemType} section={section} readOnly={readOnly} />
      ) : panels?.[section] ? (
        panels[section](data)
      ) : section === "units" ? (
        <UnitsTab data={data} setData={setData} readOnly={readOnly} />
      ) : (
        <StorageTab data={data} setData={setData} readOnly={readOnly} />
      )}
    </div>
  );
}

type ItemLabels = { newLabel: string; editLabel: string; emptyLabel: string };
type SetData = React.Dispatch<React.SetStateAction<Masters | null>>;

function ItemMaster({ data, setData, itemType, section, readOnly }: { data: Masters; setData: SetData; itemType: ItemType; section: Section; readOnly: boolean }) {
  const [view, setView] = useState<"items" | "categories">("items");
  const { tr } = useI18n();
  const { w, trade } = useBusiness();
  // a trader's products come in sizes (Rose water 50 ml, 500 ml): one product, its sizes together
  const sized = trade && itemType === "finished_good";
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-4 border-b border-neutral-200 bg-white px-4 py-1.5 text-sm">
        <p className="text-neutral-600">{section === "finished-goods" ? w("productsHint") : tr(SECTIONS[section].hint)}</p>
        <div className="ml-auto flex rounded border border-neutral-300 text-xs" role="tablist">
          {(["items", "categories"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className={`px-3 py-1 ${view === v ? "bg-neutral-800 text-white" : "text-neutral-700"}`}>
              {v === "items" ? tr("Items") : tr("Categories")}
            </button>
          ))}
        </div>
      </div>
      {view === "items" ? (
        sized ? <ProductsTab data={data} setData={setData} readOnly={readOnly} /> : <ItemsTab data={data} setData={setData} itemType={itemType} labels={SECTIONS[section]} readOnly={readOnly} />
      ) : (
        <CategoriesTab data={data} setData={setData} itemType={itemType} readOnly={readOnly} />
      )}
    </div>
  );
}

function shelfLabel(days: number | null, tr: (text: string, vars?: Vars) => string) {
  if (days === null) return "—";
  if (days === 0) return tr("Same day");
  if (days === 365) return tr("1 yr");
  if (days % 365 === 0) return tr("{n} yrs", { n: days / 365 });
  if (days >= 60 && days % 30 === 0) return tr("{n} months", { n: days / 30 });
  return days === 1 ? tr("1 day") : tr("{n} days", { n: days });
}

function ItemsTab({ data, setData, itemType, labels, readOnly }: { data: Masters; setData: SetData; itemType: ItemType; labels: ItemLabels; readOnly: boolean }) {
  const { t, tr, lang, unitLabel } = useI18n();
  const { can } = useSession();
  const { trade, w } = useBusiness();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<number | "all">("all");
  const [showInactive, setShowInactive] = useState(false);
  /** null = closed, "new" = creating, number = editing/viewing that item */
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const mine = useMemo(() => data.items.filter((i) => i.itemType === itemType), [data.items, itemType]);
  const categories = useMemo(() => data.categories.filter((c) => c.itemType === itemType), [data.categories, itemType]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const storeById = useMemo(() => new Map(data.storages.map((s) => [s.id, s])), [data.storages]);
  const inUse = useMemo(() => new Set(data.inUse), [data.inUse]);
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return mine.filter(
      (i) =>
        (showInactive || i.active) &&
        (cat === "all" || i.categoryId === cat) &&
        (!needle || i.name.toLowerCase().includes(needle) || (i.nameLocal ?? "").includes(q.trim()) || (i.code ?? "").toLowerCase().includes(needle)),
    );
  }, [mine, q, cat, showInactive]);
  const filtered = q.trim() !== "" || cat !== "all";

  async function move(id: number, dir: -1 | 1) {
    // swap with the neighbour the user can see (hidden inactive items keep their place)
    const v = visible.findIndex((i) => i.id === id);
    const other = visible[v + dir];
    if (!other) return;
    const ids = mine.map((i) => i.id);
    const at = ids.indexOf(id);
    const to = ids.indexOf(other.id);
    [ids[at], ids[to]] = [ids[to], ids[at]];
    const order = new Map(ids.map((x, k) => [x, k]));
    const before = data.items;
    setData((d) => d && { ...d, items: d.items.map((i) => (order.has(i.id) ? { ...i, sortOrder: order.get(i.id)! } : i)).sort((a, b) => a.sortOrder - b.sortOrder) });
    try {
      await api("/api/items/reorder", "POST", { ids }, "Reorder items");
    } catch (e) {
      // sent for approval: show the order in force until it is approved
      // not saved (yet): show the order in force
      setData((d) => d && { ...d, items: before });
      if (!sentForApproval(e)) setMsg(tr(errorText(e)));
    }
  }

  const onSaved = (item: ItemDTO, isNew: boolean) => {
    setData((d) => d && { ...d, items: isNew ? [...d.items, item] : d.items.map((i) => (i.id === item.id ? item : i)) });
    setMsg(`${t("saved")}: ${itemNames(item, lang).primary}`);
    setEditing(isNew ? "new" : null); // keep the form open for fast entry of the next item
  };
  const onRemoved = (id: number) => {
    setData((d) => d && { ...d, items: d.items.filter((i) => i.id !== id) });
    setEditing(null);
  };
  const current = typeof editing === "number" ? mine.find((i) => i.id === editing) : undefined;
  const th = "border-b border-neutral-200 px-3 py-2";
  const td = "border-b border-neutral-100 px-3 py-1.5";

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-neutral-200 px-4 py-2">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchItems")} data-testid="item-search" className="w-64 rounded border border-neutral-300 px-2 py-1.5 text-sm" />
          <select value={cat} onChange={(e) => setCat(e.target.value === "all" ? "all" : Number(e.target.value))} className="rounded border border-neutral-300 px-2 py-1.5 text-sm" aria-label={t("category")}>
            <option value="all">{t("allCategories")}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{lang !== "en" && c.nameLocal ? c.nameLocal : tr(c.name)}</option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-sm text-neutral-700">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            {t("showInactive")}
          </label>
          <span className="text-xs text-neutral-500">{t("itemsCount", { n: mine.length, a: mine.filter((i) => i.active).length })}</span>
          {!readOnly && (
            <button type="button" onClick={() => setEditing("new")} data-testid="new-item" className="ml-auto rounded bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">
              + {tr(labels.newLabel)}
            </button>
          )}
        </div>
        {msg && (
          <div role="status" className="flex items-center justify-between border-b border-emerald-100 bg-emerald-50 px-4 py-1.5 text-sm text-emerald-900">
            {msg}
            <button type="button" onClick={() => setMsg(null)} aria-label={tr("Dismiss")} className="text-emerald-700">×</button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm" data-testid="items-table">
            <thead className="sticky top-0 z-10 bg-neutral-100 text-left text-xs uppercase tracking-wide text-neutral-600">
              <tr>
                <th className={`${th} w-20`} title={trade ? undefined : t("orderHint")}>{t("order")}</th>
                <th className={`${th} w-28`}>{t("code")}</th>
                <th className={th}>{tr("Name")}</th>
                <th className={th}>{t("category")}</th>
                <th className={`${th} w-20`}>{t("unit")}</th>
                <th className={`${th} w-28`}>{tr("Shelf life")}</th>
                {!trade && <th className={th}>{tr("Storage")}</th>}
                <th className={`${th} w-24`}>{t("status")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr>
                  <td colSpan={trade ? 7 : 8} className="px-3 py-10 text-center text-neutral-500">{mine.length === 0 ? tr(labels.emptyLabel) : t("noMatches")}</td>
                </tr>
              )}
              {visible.map((it, k) => {
                const n = itemNames(it, lang);
                const c = it.categoryId ? catById.get(it.categoryId) : undefined;
                const st = it.storageId ? storeById.get(it.storageId) : undefined;
                return (
                  <tr key={it.id} data-testid={`item-row-${it.name}`} onClick={() => setEditing(it.id)}
                    className={`cursor-pointer ${editing === it.id ? "bg-orange-50" : "hover:bg-neutral-50"} ${it.active ? "" : "text-neutral-400"}`}>
                    <td className="border-b border-neutral-100 px-2 py-1.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-0.5">
                        <span className="tabular w-6 text-right text-neutral-500">{k + 1}</span>
                        {!readOnly && (
                          <>
                            <button type="button" disabled={filtered || k === 0} onClick={() => void move(it.id, -1)} aria-label={`${t("moveUp")} ${n.primary}`} title={t("moveUp")} className="rounded px-1 text-neutral-500 hover:bg-neutral-200 disabled:opacity-20">↑</button>
                            <button type="button" disabled={filtered || k === visible.length - 1} onClick={() => void move(it.id, 1)} aria-label={`${t("moveDown")} ${n.primary}`} title={t("moveDown")} className="rounded px-1 text-neutral-500 hover:bg-neutral-200 disabled:opacity-20">↓</button>
                          </>
                        )}
                      </div>
                    </td>
                    <td className={`${td} font-mono text-xs`}>{it.code ?? ""}</td>
                    <td className={td}>
                      <span className="font-medium">{n.primary}</span>
                      {n.secondary && <span className="ml-2 text-xs text-neutral-500">{n.secondary}</span>}
                    </td>
                    <td className={`${td} text-neutral-600`}>{c ? (lang !== "en" && c.nameLocal ? c.nameLocal : tr(c.name)) : "—"}</td>
                    <td className={`${td} text-neutral-600`}>{unitLabel(it.unit)}</td>
                    <td className={`${td} tabular`} data-testid="shelf-life">{shelfLabel(it.shelfLifeDays, tr)}</td>
                    {!trade && <td className={`${td} text-neutral-600`}>{st ? tr(itemNames(st, lang).primary) : "—"}</td>}
                    <td className={td}>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${it.active ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-500"}`}>{it.active ? t("active") : t("inactive")}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="px-4 py-3 text-xs text-neutral-500">{trade ? w("inactiveHint") : `${t("orderHint")} ${t("inactiveHint")}`}</p>
        </div>
      </section>

      {editing !== null && (
        <ItemForm
          key={editing === "new" ? `new-${mine.length}` : editing}
          item={current}
          itemType={itemType}
          labels={labels}
          units={data.units}
          categories={categories}
          storages={data.storages}
          suppliers={data.suppliers}
          localLanguage={data.org.localLanguage}
          defaultCategoryId={cat === "all" ? null : cat}
          readOnly={readOnly}
          canDelete={!!current && can("masters.delete") && !inUse.has(current.id)}
          usedInProjections={!!current && inUse.has(current.id)}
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
  itemType: ItemType;
  labels: ItemLabels;
  units: UnitDTO[];
  categories: CategoryDTO[];
  storages: StorageDTO[];
  suppliers: SupplierDTO[];
  localLanguage: string | null;
  defaultCategoryId: number | null;
  readOnly: boolean;
  canDelete: boolean;
  usedInProjections: boolean;
  onSaved: (item: ItemDTO, isNew: boolean) => void;
  onRemoved: (id: number) => void;
  onClose: () => void;
}) {
  const { item, units, categories, storages, localLanguage, readOnly, itemType } = props;
  const { t, tr, lang, langName, unitLabel } = useI18n();
  // a trader buys his products ready-made: they expire from when he receives them, he buys them
  // from a vendor at a usual price, and there's no storage place or recipe to set
  const { trade, w } = useBusiness();
  const bought = trade || itemType !== "finished_good";
  const activeUnits = units.filter((u) => u.active || u.id === item?.unitId);
  const [f, setF] = useState({
    name: item?.name ?? "",
    nameLocal: item?.nameLocal ?? "",
    code: item?.code ?? "",
    categoryId: item ? item.categoryId : (props.defaultCategoryId ?? categories[0]?.id ?? null),
    unitId: item?.unitId ?? activeUnits[0]?.id ?? 0,
    shelfLife: item?.shelfLifeDays != null ? String(item.shelfLifeDays) : "",
    storageId: item ? item.storageId : (storages.find((s) => s.active)?.id ?? null),
    active: item?.active ?? true,
    purchasePrice: item?.purchasePrice != null ? String(item.purchasePrice) : "",
    preferredSupplierId: item?.preferredSupplierId ?? null,
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const unit = units.find((u) => u.id === f.unitId);
  const title = item ? (readOnly ? itemNames(item, lang).primary : tr(props.labels.editLabel)) : tr(props.labels.newLabel);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) {
      setErr(`${t("name")}: ${t("required")}`);
      nameRef.current?.focus();
      return;
    }
    const shelf = f.shelfLife.trim() === "" ? null : Number(f.shelfLife);
    if (shelf !== null && (!Number.isInteger(shelf) || shelf < 0 || shelf > 3650)) return setErr(tr("Shelf life: whole days between 0 and 3650"));
    const price = f.purchasePrice.trim() === "" ? null : Number(f.purchasePrice);
    if (price !== null && !(price >= 0)) return setErr(tr("Usual price: enter a number"));
    setBusy(true);
    setErr(null);
    try {
      const payload = { itemType, name: f.name, nameLocal: f.nameLocal || null, code: f.code || null, categoryId: f.categoryId, unitId: f.unitId, shelfLifeDays: shelf, storageId: f.storageId, active: f.active, purchasePrice: price, preferredSupplierId: f.preferredSupplierId };
      const { item: saved } = item
        ? await api<{ item: ItemDTO }>(`/api/items/${item.id}`, "PUT", { ...payload, sortOrder: item.sortOrder }, `Update ${f.name}`)
        : await api<{ item: ItemDTO }>("/api/items", "POST", payload, `Add ${f.name}`);
      props.onSaved(saved, !item);
    } catch (e2) {
      if (sentForApproval(e2)) props.onClose();
      else setErr(tr(errorText(e2)));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!item || !window.confirm(tr("Permanently delete {name}? It has never been used, so no history is lost. This cannot be undone.", { name: itemNames(item, lang).primary }))) return;
    try {
      await api(`/api/items/${item.id}`, "DELETE", undefined, `Delete ${item.name}`);
      props.onRemoved(item.id);
    } catch (e) {
      if (sentForApproval(e)) props.onClose();
      else setErr(tr(errorText(e)));
    }
  }

  const field = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none disabled:bg-neutral-50";
  return (
    <aside className="w-[25rem] shrink-0 overflow-auto border-l border-neutral-200 bg-white" aria-label={title}>
      <form onSubmit={save} onKeyDown={(e) => e.key === "Escape" && props.onClose()} className="space-y-4 p-4" data-testid="item-form">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{title}</h2>
          <button type="button" onClick={props.onClose} aria-label={tr("Close")} className="text-neutral-400 hover:text-neutral-700">×</button>
        </div>
        <fieldset disabled={readOnly} className="space-y-4">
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
                  <option key={u.id} value={u.id}>{u.code} — {lang !== "en" && u.nameLocal ? u.nameLocal : tr(u.name)}</option>
                ))}
              </select>
              {unit && <span className="mt-1 block text-xs text-neutral-500">{unit.allowDecimal ? t("allowDecimal") : t("wholeOnly")}</span>}
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-neutral-600">{t("code")}</span>
              <input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} className={`${field} font-mono`} name="code" maxLength={32} placeholder={tr("optional")} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="mb-1 block text-neutral-600">{tr("Shelf life (days)")}</span>
              <input value={f.shelfLife} onChange={(e) => setF({ ...f, shelfLife: e.target.value.replace(/[^0-9]/g, "") })} inputMode="numeric" className={`${field} tabular`} name="shelfLife" placeholder={tr("e.g. 15")} />
              <span className="mt-1 block text-xs text-neutral-500">
                {f.shelfLife === ""
                  ? tr("Leave empty if it doesn't expire")
                  : bought
                    ? tr("Expires {when} after it is received", { when: shelfLabel(Number(f.shelfLife), tr).toLowerCase() })
                    : tr("Expires {when} after it is made", { when: shelfLabel(Number(f.shelfLife), tr).toLowerCase() })}
              </span>
            </label>
            {!trade && <label className="block text-sm">
              <span className="mb-1 block text-neutral-600">{tr("Storage")}</span>
              <select value={f.storageId ?? ""} onChange={(e) => setF({ ...f, storageId: e.target.value ? Number(e.target.value) : null })} className={field} name="storage">
                <option value="">{t("none")}</option>
                {storages.filter((s) => s.active || s.id === f.storageId).map((s) => (
                  <option key={s.id} value={s.id}>{tr(itemNames(s, lang).primary)}{s.condition ? ` (${tr(s.condition)})` : ""}</option>
                ))}
              </select>
            </label>}
          </div>
          <label className="block text-sm">
            <span className="mb-1 block text-neutral-600">{t("category")}</span>
            <select value={f.categoryId ?? ""} onChange={(e) => setF({ ...f, categoryId: e.target.value ? Number(e.target.value) : null })} className={field} name="category">
              <option value="">{t("none")}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{lang !== "en" && c.nameLocal ? c.nameLocal : tr(c.name)}</option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} name="active" />
            <span>
              {t("active")}
              <span className="block text-xs text-neutral-500">{w("inactiveHint")}</span>
            </span>
          </label>
          {bought && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="mb-1 block text-neutral-600">{tr("Usual vendor")}</span>
                <select value={f.preferredSupplierId ?? ""} onChange={(e) => setF({ ...f, preferredSupplierId: e.target.value ? Number(e.target.value) : null })} className={field} name="vendor">
                  <option value="">{t("none")}</option>
                  {props.suppliers.filter((v) => v.active || v.id === f.preferredSupplierId).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-neutral-600">{unit ? tr("Usual price (₹ per {unit})", { unit: unitLabel(unit.code) }) : tr("Usual price (₹ per unit)")}</span>
                <input value={f.purchasePrice} onChange={(e) => setF({ ...f, purchasePrice: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className={`${field} tabular`} name="purchasePrice" placeholder={tr("optional")} />
              </label>
              <span className="col-span-2 -mt-1 text-xs text-neutral-500">{trade ? tr("What you usually pay. It fills in the rate when you add stock bought. Selling prices are under Prices.") : tr("Used to pre-fill purchase orders. Selling prices of products are in Masters → Prices.")}</span>
            </div>
          )}
        </fieldset>
        {item && <AuditLine className="block text-xs text-neutral-500" updatedBy={item.updatedBy} updatedAt={item.updatedAt} />}
        {item && itemType === "finished_good" && !trade && (
          <Link href={`/bom?item=${item.id}`} className="block rounded border border-neutral-200 px-3 py-2 text-sm text-brand hover:bg-orange-50">
            {tr("Bill of materials for {name} →", { name: itemNames(item, lang).primary })}
          </Link>
        )}
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
        {!readOnly && (
          <div className="flex items-center gap-2 pt-2">
            <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50">{t("save")}</button>
            <button type="button" onClick={props.onClose} className="rounded border border-neutral-300 px-3 py-1.5 text-sm">{t("cancel")}</button>
          </div>
        )}
        {item && !readOnly && (
          <div className="border-t border-neutral-100 pt-3 text-xs text-neutral-500" data-testid="delete-area">
            {props.canDelete ? (
              <button type="button" onClick={() => void remove()} className="text-red-600 hover:underline">{tr("Delete permanently (never used)")}</button>
            ) : props.usedInProjections ? (
              tr("Used in past records, so it can't be deleted — untick Active to retire it. History stays correct.")
            ) : (
              tr("To retire an item, untick Active. Only an administrator can delete items that were never used.")
            )}
          </div>
        )}
      </form>
    </aside>
  );
}
