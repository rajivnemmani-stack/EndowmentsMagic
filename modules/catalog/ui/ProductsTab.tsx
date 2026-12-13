"use client";
import { useMemo, useRef, useState } from "react";
import { AuditLine, errorText, sentForApproval, todayIST, useI18n, useJson } from "@/modules/platform/client";
import { useBusiness, useSession } from "@/modules/identity/client";
import { productKey, SIZE_UNITS, sizeInName, sizeLabel, withoutSize, type SizeUnit } from "../size";
import type { ItemDTO } from "../types";
import { api, type Masters } from "./useMasters";

/**
 * A trader's products, each with its sizes: Rose water in 50 ml, 200 ml and 500 ml is one product
 * here, not three. Each size is still its own item underneath (own stock, own price, own name on the
 * bill: "Rose water 500 ml"), saved one by one through the usual item routes.
 */

type SetData = React.Dispatch<React.SetStateAction<Masters | null>>;
interface Product {
  key: string;
  base: string;
  sizes: ItemDTO[];
}

/** 50 ml before 500 ml before 1 L; 250 g before 1 kg */
const inSmallUnits = (i: ItemDTO) => (i.size === null ? 0 : i.size * (i.sizeUnit === "l" || i.sizeUnit === "kg" ? 1000 : 1));
const bySize = (a: ItemDTO, b: ItemDTO) => inSmallUnits(a) - inSmallUnits(b) || a.id - b.id;

export function productsOf(items: ItemDTO[]): Product[] {
  const by = new Map<string, Product>();
  for (const it of [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)) {
    const key = productKey(it.baseName);
    const p = by.get(key) ?? { key, base: it.baseName, sizes: [] };
    p.sizes.push(it);
    by.set(key, p);
  }
  for (const p of by.values()) p.sizes.sort(bySize);
  return [...by.values()];
}

/** what the item routes take, from a saved item: its product name without the size */
function asInput(i: ItemDTO, change: Partial<{ name: string; nameLocal: string | null; size: number | null; sizeUnit: SizeUnit | null }> = {}) {
  return {
    itemType: i.itemType,
    name: i.size === null ? i.name : i.baseName,
    nameLocal: i.nameLocal === null ? null : withoutSize(i.nameLocal, i.size, i.sizeUnit),
    code: i.code,
    categoryId: i.categoryId,
    unitId: i.unitId,
    shelfLifeDays: i.shelfLifeDays,
    storageId: i.storageId,
    active: i.active,
    purchasePrice: i.purchasePrice,
    preferredSupplierId: i.preferredSupplierId,
    sortOrder: i.sortOrder,
    size: i.size,
    sizeUnit: i.sizeUnit,
    ...change,
  };
}

interface PriceRevision {
  itemId: number;
  groupId: number | null;
  price: number;
  state: "past" | "current" | "upcoming";
}

export function ProductsTab({ data, setData, readOnly }: { data: Masters; setData: SetData; readOnly: boolean }) {
  const { t, tr, lang, unitLabel } = useI18n();
  const { w } = useBusiness();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<number | "all">("all");
  const [showInactive, setShowInactive] = useState(false);
  /** null = closed; else the sizes being edited (none yet for a new product) and the form's key */
  const [editing, setEditing] = useState<{ ids: number[]; n: number } | null>(null);
  const formN = useRef(0);
  const open = (ids: number[]) => {
    setMsg(null);
    setEditing({ ids, n: ++formN.current });
  };
  const [msg, setMsg] = useState<string | null>(null);
  const prices = useJson<{ revisions: PriceRevision[] }>("/api/prices");
  const priceOf = useMemo(() => new Map((prices.data?.revisions ?? []).filter((r) => r.groupId === null && r.state === "current").map((r) => [r.itemId, r.price])), [prices.data]);

  const mine = useMemo(() => data.items.filter((i) => i.itemType === "finished_good"), [data.items]);
  const categories = useMemo(() => data.categories.filter((c) => c.itemType === "finished_good"), [data.categories]);
  const catName = (id: number | null) => {
    const c = id === null ? undefined : categories.find((x) => x.id === id);
    return c ? (lang !== "en" && c.nameLocal ? c.nameLocal : tr(c.name)) : "-";
  };
  const products = useMemo(() => productsOf(mine), [mine]);
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return products.filter(
      (p) =>
        (showInactive || p.sizes.some((s) => s.active)) &&
        (cat === "all" || p.sizes.some((s) => s.categoryId === cat)) &&
        (!needle || p.sizes.some((s) => s.name.toLowerCase().includes(needle) || (s.nameLocal ?? "").includes(q.trim()) || (s.code ?? "").toLowerCase().includes(needle))),
    );
  }, [products, q, cat, showInactive]);
  const filtered = q.trim() !== "" || cat !== "all";
  // made before sizes existed: "500 ml Rosewater", "Rose Water 200 ml"; offered as sizes in one go
  const messy = useMemo(() => mine.filter((i) => i.active && i.size === null && sizeInName(i.name)), [mine]);
  const [tidying, setTidying] = useState(false);
  const [tidyBusy, setTidyBusy] = useState(false);
  async function tidy() {
    setTidyBusy(true);
    setMsg(null);
    const done: ItemDTO[] = [];
    const skipped: string[] = [];
    let waiting = 0;
    // the same size of the same product twice ("500 ml Rosewater", "Rose Water 500 ml"): the first only
    const slot = (base: string, size: number | null, unit: string | null) => `${productKey(base)}|${sizeLabel(size, unit)}`;
    const taken = new Set(mine.filter((i) => i.size !== null).map((i) => slot(i.baseName, i.size, i.sizeUnit)));
    try {
      for (const i of messy) {
        const s = sizeInName(i.name)!;
        const at = slot(s.base, s.size, s.unit);
        if (taken.has(at)) {
          skipped.push(i.name);
          continue;
        }
        taken.add(at);
        // a local name keeps its words; the size is added to it only if it doesn't say it already
        const local = i.nameLocal ? (sizeInName(i.nameLocal)?.base ?? i.nameLocal) : null;
        try {
          const { item } = await api<{ item: ItemDTO }>(`/api/items/${i.id}`, "PUT", asInput(i, { name: s.base, nameLocal: local, size: s.size, sizeUnit: s.unit }), `Size of ${i.name}`);
          done.push(item);
        } catch (e) {
          if (!sentForApproval(e)) throw e;
          waiting++;
        }
      }
      setTidying(false);
      setMsg(
        [
          done.length === 1 ? tr("1 product is now a size of its product.") : done.length ? tr("{n} products are now sizes of their products.", { n: done.length }) : "",
          waiting ? tr("{n} sent for approval.", { n: waiting }) : "",
          skipped.length ? tr("Left as they were, as that size is already there: {names}. Open the product to untick the one you don't sell.", { names: skipped.join(", ") }) : "",
        ].filter(Boolean).join(" "),
      );
    } catch (e) {
      setMsg(tr(errorText(e)));
    } finally {
      if (done.length) setData((d) => d && { ...d, items: d.items.map((x) => done.find((y) => y.id === x.id) ?? x) });
      setTidyBusy(false);
    }
  }

  async function move(key: string, dir: -1 | 1) {
    const at = visible.findIndex((p) => p.key === key);
    const other = visible[at + dir];
    if (!other) return;
    const order = products.map((p) => p.key);
    const a = order.indexOf(key);
    const b = order.indexOf(other.key);
    [order[a], order[b]] = [order[b], order[a]];
    const byKey = new Map(products.map((p) => [p.key, p]));
    const ids = order.flatMap((k) => byKey.get(k)!.sizes.map((s) => s.id));
    const rank = new Map(ids.map((id, k) => [id, k]));
    const before = data.items;
    setData((d) => d && { ...d, items: d.items.map((i) => (rank.has(i.id) ? { ...i, sortOrder: rank.get(i.id)! } : i)).sort((x, y) => x.sortOrder - y.sortOrder) });
    try {
      await api("/api/items/reorder", "POST", { ids }, "Reorder products");
    } catch (e) {
      // not saved (yet): show the order in force
      setData((d) => d && { ...d, items: before });
      if (!sentForApproval(e)) setMsg(tr(errorText(e)));
    }
  }

  // pinned to the sizes it opened with, so a rename (a new grouping key) keeps the form on them
  const editedSizes = editing ? mine.filter((i) => editing.ids.includes(i.id)).sort(bySize) : [];
  const current: Product | undefined = editedSizes.length ? { key: productKey(editedSizes[0].baseName), base: editedSizes[0].baseName, sizes: editedSizes } : undefined;
  const th = "border-b border-neutral-200 px-3 py-2";
  const td = "border-b border-neutral-100 px-3 py-2 align-top";

  return (
    <div className="flex min-h-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 px-4 py-2 sm:gap-3">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchItems")} data-testid="item-search" className="w-full rounded border border-neutral-300 px-2 py-1.5 text-sm sm:w-64" />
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
          <span className="text-xs text-neutral-500">{products.length === 1 ? tr("1 product") : tr("{n} products", { n: products.length })}</span>
          {!readOnly && (
            <button type="button" onClick={() => open([])} data-testid="new-item" className="ml-auto rounded bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">
              + {tr("New product")}
            </button>
          )}
        </div>
        {!readOnly && messy.length > 0 && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900" data-testid="size-tidy">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {messy.length === 1
                  ? tr("1 product has its size in the name, like {example}.", { example: messy[0].name })
                  : tr("{n} products have their size in the name, like {example}.", { n: messy.length, example: messy[0].name })}{" "}
                {tr("Make them sizes, so each product shows once with its sizes?")}
              </span>
              {!tidying && <button type="button" onClick={() => setTidying(true)} className="font-semibold underline" data-testid="size-tidy-open">{tr("Show me")}</button>}
            </div>
            {tidying && (
              <div className="mt-2 space-y-2">
                <ul className="divide-y divide-amber-100 rounded-lg border border-amber-200 bg-white" data-testid="size-tidy-list">
                  {messy.map((i) => {
                    const s = sizeInName(i.name)!;
                    return (
                      <li key={i.id} className="flex flex-wrap items-center gap-x-2 px-3 py-1.5">
                        <span className="text-neutral-500 line-through">{i.name}</span>
                        <span aria-hidden>→</span>
                        <span className="font-medium text-neutral-900">{s.base}</span>
                        <span className="rounded-full border border-neutral-300 px-2 text-xs text-neutral-700">{sizeLabel(s.size, s.unit)}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-xs">{tr("Stock, prices and bills stay the same; the name is just written as the product and its size.")}</p>
                <div className="flex gap-2">
                  <button type="button" disabled={tidyBusy} onClick={() => void tidy()} className="rounded bg-brand px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50" data-testid="size-tidy-go">{tr("Make them sizes")}</button>
                  <button type="button" onClick={() => setTidying(false)} className="rounded border border-amber-300 bg-white px-3 py-1.5 text-sm">{t("cancel")}</button>
                </div>
              </div>
            )}
          </div>
        )}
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
                {!readOnly && <th className={`${th} hidden w-20 sm:table-cell`}>{t("order")}</th>}
                <th className={th}>{tr("Product")}</th>
                <th className={th}>{tr("Sizes")}</th>
                <th className={`${th} hidden sm:table-cell`}>{t("category")}</th>
                <th className={`${th} hidden w-24 sm:table-cell`}>{t("status")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-neutral-500">{products.length === 0 ? tr("No products yet. Add what you sell.") : t("noMatches")}</td>
                </tr>
              )}
              {visible.map((p, k) => {
                const live = p.sizes.some((s) => s.active);
                const first = p.sizes[0];
                const local = first.nameLocal ? withoutSize(first.nameLocal, first.size, first.sizeUnit) : null;
                const shown = p.sizes.filter((s) => showInactive || s.active);
                return (
                  <tr key={p.key} data-testid={`product-row-${p.base}`} onClick={() => open(p.sizes.map((x) => x.id))}
                    className={`cursor-pointer ${editing?.ids.some((id) => p.sizes.some((x) => x.id === id)) ? "bg-orange-50" : "hover:bg-neutral-50"} ${live ? "" : "text-neutral-400"}`}>
                    {!readOnly && (
                      <td className="hidden border-b border-neutral-100 px-2 py-2 align-top sm:table-cell" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-0.5">
                          <span className="tabular w-6 text-right text-neutral-500">{k + 1}</span>
                          <button type="button" disabled={filtered || k === 0} onClick={() => void move(p.key, -1)} aria-label={`${t("moveUp")} ${p.base}`} title={t("moveUp")} className="rounded px-1 text-neutral-500 hover:bg-neutral-200 disabled:opacity-20">↑</button>
                          <button type="button" disabled={filtered || k === visible.length - 1} onClick={() => void move(p.key, 1)} aria-label={`${t("moveDown")} ${p.base}`} title={t("moveDown")} className="rounded px-1 text-neutral-500 hover:bg-neutral-200 disabled:opacity-20">↓</button>
                        </div>
                      </td>
                    )}
                    <td className={td}>
                      <span className="font-medium">{lang !== "en" && local ? local : p.base}</span>
                      {lang === "en" && local && <span className="ml-2 text-xs text-neutral-500">{local}</span>}
                    </td>
                    <td className={td} data-testid="product-sizes">
                      <div className="flex flex-wrap gap-1">
                        {shown.map((s) => (
                          <span key={s.id} className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${s.active ? "border-neutral-300 text-neutral-700" : "border-neutral-200 text-neutral-400 line-through"}`}>
                            {s.size === null ? tr("one size") : sizeLabel(s.size, s.sizeUnit)}
                            <span className="text-neutral-400"> · {unitLabel(s.unit)}</span>
                            {priceOf.has(s.id) && <span className="text-neutral-500"> · ₹{priceOf.get(s.id)!.toLocaleString("en-IN")}</span>}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className={`${td} hidden text-neutral-600 sm:table-cell`}>{catName(first.categoryId)}</td>
                    <td className={`${td} hidden sm:table-cell`}>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${live ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-500"}`}>{live ? t("active") : t("inactive")}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="px-4 py-3 text-xs text-neutral-500">{w("inactiveHint")}</p>
        </div>
      </section>

      {editing !== null && (
        <ProductForm
          key={editing.n}
          product={current}
          all={mine}
          data={data}
          priceOf={priceOf}
          others={products.filter((p) => !p.sizes.some((x) => editing.ids.includes(x.id)))}
          defaultCategoryId={cat === "all" ? null : cat}
          readOnly={readOnly}
          onSaved={(saved, text) => {
            setData((d) => d && { ...d, items: [...d.items.filter((i) => !saved.some((s) => s.id === i.id)), ...saved].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id) });
            void prices.reload();
            setMsg(text);
            setEditing(null);
          }}
          onPartlySaved={(saved) => {
            // the sizes are saved, the prices not: keep the form on them for a retry
            setData((d) => d && { ...d, items: [...d.items.filter((i) => !saved.some((s) => s.id === i.id)), ...saved].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id) });
            setEditing((e) => e && { ...e, ids: saved.map((x) => x.id) });
            void prices.reload();
          }}
          onRemoved={(ids, all) => {
            setData((d) => d && { ...d, items: d.items.filter((i) => !ids.includes(i.id)) });
            if (all) setEditing(null);
            else setEditing((e) => e && { ...e, ids: e.ids.filter((x) => !ids.includes(x)) });
          }}
          onSent={(text) => {
            setMsg(text);
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

interface SizeRow {
  /** the item, once saved */
  id: number | null;
  size: string;
  sizeUnit: SizeUnit;
  unitId: number;
  price: string;
  cost: string;
  code: string;
  active: boolean;
  /** stable key for React while rows are added and removed */
  k: number;
}

function ProductForm(props: {
  product?: Product;
  /** every product size, to find the saved item of a row */
  all: ItemDTO[];
  data: Masters;
  priceOf: Map<number, number>;
  others: Product[];
  defaultCategoryId: number | null;
  readOnly: boolean;
  onSaved: (saved: ItemDTO[], text: string) => void;
  onPartlySaved: (saved: ItemDTO[]) => void;
  onRemoved: (ids: number[], all: boolean) => void;
  /** sent for approval instead of saved: what to tell the person */
  onSent: (text: string) => void;
  onClose: () => void;
}) {
  const { product, data, priceOf, readOnly } = props;
  const { t, tr, lang, langName, unitLabel } = useI18n();
  const { w } = useBusiness();
  const { can } = useSession();
  const canPrice = can("prices.edit");
  const units = data.units.filter((u) => u.active || product?.sizes.some((s) => s.unitId === u.id));
  const categories = data.categories.filter((c) => c.itemType === "finished_good");
  const first = product?.sizes[0];
  const defaultUnit = (units.find((u) => u.code === "pcs") ?? units[0])?.id ?? 0;
  const nextK = useRef(100);
  const [f, setF] = useState({
    base: product?.base ?? "",
    baseLocal: first?.nameLocal ? withoutSize(first.nameLocal, first.size, first.sizeUnit) : "",
    categoryId: first ? first.categoryId : (props.defaultCategoryId ?? categories[0]?.id ?? null),
    shelfLife: first?.shelfLifeDays != null ? String(first.shelfLifeDays) : "",
    vendorId: first?.preferredSupplierId ?? null,
    active: product ? product.sizes.some((s) => s.active) : true,
  });
  // sizes grouped from old products may differ in these; only what is changed here is written to all
  const [init] = useState(f);
  const [rows, setRows] = useState<SizeRow[]>(
    product
      ? product.sizes.map((s, k) => ({
          id: s.id,
          size: s.size === null ? "" : String(s.size),
          sizeUnit: s.sizeUnit ?? "ml",
          unitId: s.unitId,
          price: priceOf.has(s.id) ? String(priceOf.get(s.id)) : "",
          cost: s.purchasePrice === null ? "" : String(s.purchasePrice),
          code: s.code ?? "",
          active: s.active,
          k,
        }))
      : [{ id: null, size: "", sizeUnit: "ml", unitId: defaultUnit, price: "", cost: "", code: "", active: true, k: 0 }],
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const title = product ? (readOnly ? product.base : tr("Edit product")) : tr("New product");
  const used = new Set(data.inUse);

  // made before sizes existed ("500 ml Rosewater"): offer to take the size out of the name
  const single = rows.length === 1 && rows[0].size === "";
  const hidden = single ? sizeInName(f.base) : null;
  const sameAs = props.others.find((p) => p.key === productKey(hidden ? hidden.base : f.base));

  const setRow = (k: number, patch: Partial<SizeRow>) => {
    setErr(null);
    setRows(rows.map((r) => (r.k === k ? { ...r, ...patch } : r)));
  };
  const addSize = () => {
    setErr(null);
    const last = rows[rows.length - 1];
    setRows([...rows, { id: null, size: "", sizeUnit: last?.sizeUnit ?? "ml", unitId: last?.unitId ?? defaultUnit, price: "", cost: "", code: "", active: true, k: nextK.current++ }]);
  };

  function problem(): string | null {
    if (!f.base.trim()) return tr("Enter the product's name");
    const shelf = f.shelfLife.trim() === "" ? null : Number(f.shelfLife);
    if (shelf !== null && (!Number.isInteger(shelf) || shelf > 3650)) return tr("Shelf life: whole days between 0 and 3650");
    // sizes no longer sold may stay as they were (an old duplicate, an old "one size")
    const selling = rows.filter((r) => r.active);
    const seen = new Set<string>();
    for (const r of rows) {
      const n = r.size.trim() === "" ? null : Number(r.size);
      if (n === null && r.active && selling.length > 1) return tr("Each size needs how much is in it (e.g. 500 ml)");
      if (n !== null && !(n > 0)) return tr("Size: more than 0");
      const label = n === null ? "" : sizeLabel(n, r.sizeUnit);
      if (r.active && seen.has(label)) return tr("{size} is there twice. Change one, or untick Still selling on one.", { size: label || tr("one size") });
      if (r.active) seen.add(label);
      if (r.price.trim() !== "" && !(Number(r.price) >= 0)) return tr("Selling price: enter a number");
      if (r.cost.trim() !== "" && !(Number(r.cost) >= 0)) return tr("Cost price: enter a number");
    }
    return null;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const bad = problem();
    if (bad) {
      setErr(bad);
      if (!f.base.trim()) nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setErr(null);
    let saved: ItemDTO[] = [];
    const labelOf = (r: SizeRow) => (r.size.trim() === "" ? "" : sizeLabel(Number(r.size), r.sizeUnit));
    const repeated = (r: SizeRow) => rows.some((x) => x.k !== r.k && labelOf(x) === labelOf(r));
    const sizes = rows.map((r) => {
      const old = r.id === null ? undefined : props.all.find((i) => i.id === r.id);
      // a size no longer sold that repeats another keeps its own old name (names are unique); the rest of the row is as edited
      if (old && !(f.active && r.active) && repeated(r))
        return { id: old.id, item: { ...asInput(old), code: r.code.trim() || null, unitId: r.unitId, purchasePrice: r.cost.trim() === "" ? null : Number(r.cost), active: false } };
      const size = r.size.trim() === "" ? null : Number(r.size);
      const changed = (k: keyof typeof f) => !old || f[k] !== init[k];
      return {
        id: old?.id ?? null,
        item: {
          itemType: "finished_good" as const,
          name: f.base.trim(),
          nameLocal: changed("baseLocal") ? f.baseLocal.trim() || null : old!.nameLocal === null ? null : withoutSize(old!.nameLocal, old!.size, old!.sizeUnit),
          code: r.code.trim() || null,
          categoryId: changed("categoryId") ? f.categoryId : old!.categoryId,
          unitId: r.unitId,
          shelfLifeDays: changed("shelfLife") ? (f.shelfLife.trim() === "" ? null : Number(f.shelfLife)) : old!.shelfLifeDays,
          storageId: old?.storageId ?? null,
          active: f.active && r.active,
          purchasePrice: r.cost.trim() === "" ? null : Number(r.cost),
          preferredSupplierId: changed("vendorId") ? f.vendorId : old!.preferredSupplierId,
          sortOrder: old?.sortOrder,
          size,
          sizeUnit: size === null ? null : r.sizeUnit,
        },
      };
    });
    try {
      // every size together: all saved, or none
      saved = (await api<{ items: ItemDTO[] }>("/api/products", "POST", { sizes }, `${product ? "Update" : "Add"} ${f.base.trim()}`)).items;
      const idOf = new Map(rows.map((r, k) => [r.k, saved[k].id]));
      setRows(rows.map((r) => ({ ...r, id: idOf.get(r.k) ?? r.id })));
      // selling prices from today, for the sizes whose price was typed or changed
      const changed = rows
        .map((r) => ({ itemId: idOf.get(r.k)!, price: r.price.trim() }))
        .filter((r) => r.price !== "" && Number(r.price) !== priceOf.get(r.itemId));
      if (canPrice && changed.length)
        await api("/api/prices", "POST", { effectiveFrom: todayIST(), groupId: null, note: null, prices: changed.map((r) => ({ itemId: r.itemId, price: Number(r.price) })) }, `Prices of ${f.base.trim()}`);
      const noPrice = rows.filter((r) => r.active && r.price.trim() === "" && !priceOf.has(idOf.get(r.k)!)).length;
      props.onSaved(
        saved,
        noPrice && !canPrice
          ? tr("Saved {name}. Ask the owner to set its selling price under Prices.", { name: f.base.trim() })
          : tr("Saved {name}.", { name: f.base.trim() }),
      );
    } catch (e2) {
      if (saved.length) props.onPartlySaved(saved);
      if (sentForApproval(e2))
        props.onSent(
          rows.some((r) => r.price.trim() !== "" && (r.id === null || Number(r.price) !== priceOf.get(r.id)))
            ? tr("{name} was sent for approval. Its selling prices are not saved yet: set them under Prices once it is approved.", { name: f.base.trim() })
            : tr("{name} was sent for approval.", { name: f.base.trim() }),
        );
      else setErr(saved.length ? tr("{name} is saved, but its prices are not: {error}", { name: f.base.trim(), error: tr(errorText(e2)) }) : tr(errorText(e2)));
    } finally {
      setBusy(false);
    }
  }

  const neverUsed = !!product && product.sizes.every((s) => !used.has(s.id));
  async function remove() {
    if (!product || !window.confirm(tr("Permanently delete {name}? It has never been used, so no history is lost. This cannot be undone.", { name: product.base }))) return;
    const gone: number[] = [];
    try {
      for (const s of product.sizes) {
        await api(`/api/items/${s.id}`, "DELETE", undefined, `Delete ${s.name}`);
        gone.push(s.id);
      }
      props.onRemoved(gone, true);
    } catch (e) {
      if (gone.length) props.onRemoved(gone, false);
      if (sentForApproval(e)) props.onClose();
      else setErr(tr(errorText(e)));
    }
  }

  const field = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm focus:border-brand focus:outline-none disabled:bg-neutral-50";
  const many = rows.length > 1;
  return (
    <aside className="fixed inset-0 z-30 overflow-auto bg-white sm:static sm:inset-auto sm:z-auto sm:w-[27rem] sm:shrink-0 sm:border-l sm:border-neutral-200" aria-label={title}>
      <form onSubmit={save} onKeyDown={(e) => e.key === "Escape" && props.onClose()} className="space-y-4 p-4" data-testid="item-form">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{title}</h2>
          <button type="button" onClick={props.onClose} aria-label={tr("Close")} className="px-1 text-xl leading-none text-neutral-400 hover:text-neutral-700">×</button>
        </div>
        <fieldset disabled={readOnly} className="space-y-4">
          <label className="block text-sm">
            <span className="mb-1 block text-neutral-600">{tr("Product")} *</span>
            <input ref={nameRef} autoFocus={!product} value={f.base} onChange={(e) => { setErr(null); setF({ ...f, base: e.target.value }); }} className={field} name="name" maxLength={110} placeholder={tr("e.g. Rose water")} />
            <span className="mt-1 block text-xs text-neutral-500">{tr("Just the name. Sizes like 500 ml go below.")}</span>
          </label>
          {hidden && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-900" data-testid="size-in-name">
              {tr("The name has a size in it.")}{" "}
              <button type="button" className="font-semibold underline" data-testid="size-from-name"
                onClick={() => { setF({ ...f, base: hidden.base }); setRows([{ ...rows[0], size: String(hidden.size), sizeUnit: hidden.unit }]); }}>
                {tr("Make it {name}, size {size}", { name: hidden.base, size: sizeLabel(hidden.size, hidden.unit) })}
              </button>
            </div>
          )}
          {sameAs && !hidden && (
            <p className="rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-sm text-sky-900" data-testid="joins-product">
              {tr("Saving joins it to {name}: its sizes will show together.", { name: sameAs.base })}
            </p>
          )}
          {data.org.localLanguage && (
            <label className="block text-sm">
              <span className="mb-1 block text-neutral-600">{t("nameLocal", { lang: langName(data.org.localLanguage) })}</span>
              <input value={f.baseLocal} onChange={(e) => setF({ ...f, baseLocal: e.target.value })} className={field} name="nameLocal" maxLength={110} lang={data.org.localLanguage} />
            </label>
          )}

          <section className="space-y-2" aria-label={tr("Sizes")}>
            <div>
              <h3 className="text-sm font-semibold text-neutral-800">{tr("Sizes")}</h3>
              <p className="text-xs text-neutral-500">{tr("Each size has its own price and stock. One size only? Leave the size empty.")}</p>
              <p className="text-xs text-neutral-500">{tr("Cost price is what you buy it for. It fills in when you add stock, so profit comes out right.")}</p>
            </div>
            {rows.map((r) => {
              const unit = units.find((u) => u.id === r.unitId);
              const per = unit ? unitLabel(unit.code) : "";
              const isUsed = r.id !== null && used.has(r.id);
              return (
                <div key={r.k} className={`space-y-2 rounded-lg border p-2.5 ${r.active ? "border-neutral-200" : "border-neutral-200 bg-neutral-50"}`} data-testid="size-row">
                  <div className="grid grid-cols-[1fr_4.5rem_1fr] items-end gap-2">
                    <label className="block text-xs">
                      <span className="mb-1 block text-neutral-600">{tr("Size")}{many ? " *" : ""}</span>
                      <input value={r.size} onChange={(e) => setRow(r.k, { size: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className={`${field} tabular`} name="size" placeholder={many ? "500" : tr("e.g. 500")} aria-label={tr("Size")} />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block text-transparent" aria-hidden>.</span>
                      <select value={r.sizeUnit} onChange={(e) => setRow(r.k, { sizeUnit: e.target.value as SizeUnit })} className={field} name="sizeUnit" aria-label={tr("Size in")}>
                        {SIZE_UNITS.map((u) => <option key={u} value={u}>{u === "l" ? "L" : u}</option>)}
                      </select>
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block text-neutral-600">{tr("Sold by")}</span>
                      <select value={r.unitId} onChange={(e) => setRow(r.k, { unitId: Number(e.target.value) })} className={field} name="soldBy">
                        {units.map((u) => <option key={u.id} value={u.id}>{lang !== "en" && u.nameLocal ? u.nameLocal : tr(u.name)}</option>)}
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block text-xs">
                      <span className="mb-1 block text-neutral-600">{tr("Selling price (₹ per {unit})", { unit: per })}</span>
                      <input value={r.price} disabled={!canPrice} onChange={(e) => setRow(r.k, { price: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className={`${field} tabular`} name="price" placeholder={canPrice ? tr("optional") : "-"} />
                    </label>
                    <label className="block text-xs">
                      <span className="mb-1 block text-neutral-600">{tr("Cost price (₹ per {unit})", { unit: per })}</span>
                      <input value={r.cost} onChange={(e) => setRow(r.k, { cost: e.target.value.replace(/[^0-9.]/g, "") })} inputMode="decimal" className={`${field} tabular`} name="cost" placeholder={tr("optional")} />
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input value={r.code} onChange={(e) => setRow(r.k, { code: e.target.value.toUpperCase() })} className={`${field} w-28 font-mono text-xs`} name="code" maxLength={32} placeholder={tr("Code (optional)")} aria-label={t("code")} />
                    <span className="flex-1" />
                    {r.id === null ? (
                      many && <button type="button" onClick={() => setRows(rows.filter((x) => x.k !== r.k))} className="text-xs text-neutral-500 underline hover:text-red-700" data-testid="size-remove">{tr("Remove")}</button>
                    ) : (
                      many && (
                        <label className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs text-neutral-700" title={isUsed ? tr("Used on bills, so it stays; untick to stop selling it.") : undefined}>
                          <input type="checkbox" checked={r.active} onChange={(e) => setRow(r.k, { active: e.target.checked })} name="sizeActive" />
                          {tr("Still selling")}
                        </label>
                      )
                    )}
                  </div>
                </div>
              );
            })}
            {!readOnly && (
              <button type="button" onClick={addSize} className="w-full rounded-lg border border-dashed border-neutral-300 py-2 text-sm font-medium text-brand hover:bg-orange-50" data-testid="size-add">
                + {tr("Add a size")}
              </button>
            )}
          </section>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="mb-1 block text-neutral-600">{t("category")}</span>
              <select value={f.categoryId ?? ""} onChange={(e) => setF({ ...f, categoryId: e.target.value ? Number(e.target.value) : null })} className={field} name="category">
                <option value="">{t("none")}</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{lang !== "en" && c.nameLocal ? c.nameLocal : tr(c.name)}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-neutral-600">{tr("Usual vendor")}</span>
              <select value={f.vendorId ?? ""} onChange={(e) => setF({ ...f, vendorId: e.target.value ? Number(e.target.value) : null })} className={field} name="vendor">
                <option value="">{t("none")}</option>
                {data.suppliers.filter((v) => v.active || v.id === f.vendorId).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block text-neutral-600">{tr("Shelf life (days)")}</span>
            <input value={f.shelfLife} onChange={(e) => setF({ ...f, shelfLife: e.target.value.replace(/[^0-9]/g, "") })} inputMode="numeric" className={`${field} tabular w-32`} name="shelfLife" placeholder={tr("e.g. 365")} />
            <span className="mt-1 block text-xs text-neutral-500">{f.shelfLife === "" ? tr("Leave empty if it doesn't expire") : tr("Expires {n} days after it is received", { n: f.shelfLife })}</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={f.active} name="active"
              onChange={(e) => {
                setF({ ...f, active: e.target.checked });
                // selling it again: all its sizes, until one is unticked
                if (e.target.checked) setRows(rows.map((r) => ({ ...r, active: true })));
              }} />
            <span>
              {t("active")}
              <span className="block text-xs text-neutral-500">{w("inactiveHint")}</span>
            </span>
          </label>
        </fieldset>
        {first && <AuditLine className="block text-xs text-neutral-500" updatedBy={first.updatedBy} updatedAt={first.updatedAt} />}
        {err && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-sm text-red-700">{err}</p>}
        {!readOnly && (
          <div className="sticky bottom-0 -mx-4 flex items-center gap-2 border-t border-neutral-100 bg-white px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:p-0 sm:pt-2">
            <button type="submit" disabled={busy} className="rounded bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50" data-testid="item-save">{t("save")}</button>
            <button type="button" onClick={props.onClose} className="rounded border border-neutral-300 px-3 py-2 text-sm">{t("cancel")}</button>
          </div>
        )}
        {product && !readOnly && neverUsed && can("masters.delete") && (
          <div className="border-t border-neutral-100 pt-3 text-xs" data-testid="delete-area">
            <button type="button" onClick={() => void remove()} className="text-red-600 hover:underline">{tr("Delete permanently (never used)")}</button>
          </div>
        )}
      </form>
    </aside>
  );
}
