"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatQty, itemNames, type MsgKey, parseQty, sanitizeQtyInput, useI18n } from "@/modules/platform/client";
import { ItemCombobox, type ItemComboboxHandle, type ItemDTO } from "@/modules/catalog/client";
import type { LineDTO } from "../types";

interface Props {
  items: ItemDTO[];
  itemsById: Map<number, ItemDTO>;
  lines: LineDTO[];
  readOnly: boolean;
  /** returns false when the item is already in the list (grid then jumps to that row) */
  onAdd: (itemId: number, qty: number) => boolean;
  onUpdate: (itemId: number, qty: number) => void;
  onConfirm: (itemId: number) => void;
  onDelete: (itemId: number) => void;
  /** row to scroll to + highlight (e.g. duplicate add attempt) */
  focusItem: { itemId: number; nonce: number } | null;
}

const SOURCE_BADGE: Record<LineDTO["source"], string | null> = { manual: null, form_ocr: "OCR", ai_ocr: "AI" };

export function ProjectionGrid({ items, itemsById, lines, readOnly, onAdd, onUpdate, onConfirm, onDelete, focusItem }: Props) {
  const { t, tr, lang, unitLabel } = useI18n();
  const comboRef = useRef<ItemComboboxHandle>(null);
  const [newItem, setNewItemState] = useState<ItemDTO | null>(null);
  // the item just picked, readable at once: the quantity typed right after picking it must follow its
  // unit (no decimals for pieces) even before React has re-rendered with the new item
  const pickedRef = useRef<ItemDTO | null>(null);
  const setNewItem = (it: ItemDTO | null) => {
    pickedRef.current = it;
    setNewItemState(it);
  };
  const [newQty, setNewQty] = useState("");
  const [entryError, setEntryError] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const addedIds = useMemo(() => new Set(lines.map((l) => l.itemId)), [lines]);
  const rowRefs = useRef(new Map<number, HTMLTableRowElement>());

  useEffect(() => {
    if (!focusItem) return;
    const el = rowRefs.current.get(focusItem.itemId);
    if (!el) return;
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    el.classList.remove("row-flash");
    void el.offsetWidth; // restart animation
    el.classList.add("row-flash");
  }, [focusItem]);

  function submitEntry() {
    const newItem = pickedRef.current;
    if (!newItem) {
      setEntryError(t("pickItem"));
      comboRef.current?.focus();
      return;
    }
    const r = parseQty(newQty, newItem.allowDecimal);
    if (!r.ok) {
      setEntryError(t(`qtyErr_${r.error}` as MsgKey));
      return;
    }
    onAdd(newItem.id, r.value);
    setNewItem(null);
    setNewQty("");
    setEntryError(null);
    comboRef.current?.clear();
    comboRef.current?.focus();
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto" data-testid="grid-scroll">
      <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
        <colgroup>
          <col className="w-14" />
          <col />
          <col className="w-24" />
          <col className="w-36" />
          <col className="w-24" />
        </colgroup>
        <thead className="sticky top-0 z-20 bg-white">
          <tr className="text-left text-xs uppercase tracking-wide text-neutral-500">
            <th className="border-b border-neutral-200 px-3 py-2 font-medium">{t("sno")}</th>
            <th className="border-b border-neutral-200 px-3 py-2 font-medium">{t("item")}</th>
            <th className="border-b border-neutral-200 px-3 py-2 font-medium">{t("unit")}</th>
            <th className="border-b border-neutral-200 px-3 py-2 text-right font-medium">{t("qty")}</th>
            <th className="border-b border-neutral-200 px-3 py-2" aria-label={tr("actions")} />
          </tr>
          {!readOnly && (
            <tr className="bg-brand-soft/60" data-testid="entry-row">
              <td className="border-b border-neutral-200 px-3 py-2 text-center text-lg leading-none text-brand">+</td>
              <td className="border-b border-neutral-200 px-2 py-2">
                <ItemCombobox
                  ref={comboRef}
                  items={items}
                  addedIds={addedIds}
                  selected={newItem}
                  onSelect={(it) => {
                    setEntryError(null);
                    if (it && addedIds.has(it.id)) {
                      // already in the list: jump to that row instead of creating a duplicate
                      onAdd(it.id, NaN);
                      setEditing(it.id);
                      setNewItem(null);
                      comboRef.current?.clear();
                      return;
                    }
                    setNewItem(it);
                    if (it && !it.allowDecimal) setNewQty((q) => sanitizeQtyInput(q, false));
                  }}
                />
              </td>
              <td className="border-b border-neutral-200 px-3 py-2 text-neutral-500">{newItem ? unitLabel(newItem.unit) : "—"}</td>
              <td className="border-b border-neutral-200 px-2 py-2">
                <input
                  data-qty
                  aria-label={t("qty")}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={newQty}
                  onChange={(e) => {
                    setNewQty(sanitizeQtyInput(e.target.value, pickedRef.current?.allowDecimal ?? true));
                    setEntryError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      submitEntry();
                    }
                  }}
                  className="tabular w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-right outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                />
              </td>
              <td className="border-b border-neutral-200 px-2 py-2">
                <button
                  type="button"
                  onClick={submitEntry}
                  className="w-full rounded bg-brand px-2 py-1.5 text-xs font-medium text-white hover:opacity-90"
                  title="Enter ⏎"
                >
                  {t("add")} ⏎
                </button>
              </td>
            </tr>
          )}
          {entryError && !readOnly && (
            <tr>
              <td />
              <td colSpan={4} role="alert" className="px-3 pb-1 pt-1 text-xs text-red-600">
                {entryError}
              </td>
            </tr>
          )}
        </thead>
        <tbody>
          {lines.length === 0 && (
            <tr>
              <td colSpan={5} className="px-3 py-16 text-center text-neutral-500">
                {t("emptyGrid")}
              </td>
            </tr>
          )}
          {lines.map((line, i) => {
            const item = itemsById.get(line.itemId);
            if (!item) return null;
            const n = itemNames(item, lang);
            const badge = SOURCE_BADGE[line.source];
            return (
              <tr
                key={line.itemId}
                ref={(el) => {
                  if (el) rowRefs.current.set(line.itemId, el);
                  else rowRefs.current.delete(line.itemId);
                }}
                data-testid={`row-${item.name}`}
                className={`group ${line.needsReview ? "bg-amber-50" : "hover:bg-neutral-50"}`}
              >
                <td className="tabular border-b border-neutral-100 px-3 py-2 text-neutral-500">
                  {line.needsReview ? <span title={t("needsReview")} className="text-amber-600">⚠ </span> : null}
                  {i + 1}
                </td>
                <td className="truncate border-b border-neutral-100 px-3 py-2">
                  <span className="font-medium">{n.primary}</span>
                  <span className="ml-2 text-xs text-neutral-500">{n.secondary}</span>
                  {badge && (
                    <span className="ml-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-500">{badge}</span>
                  )}
                </td>
                <td className="border-b border-neutral-100 px-3 py-2 text-neutral-500">{unitLabel(item.unit)}</td>
                <td className="border-b border-neutral-100 px-2 py-1 text-right">
                  {editing === line.itemId && !readOnly ? (
                    <QtyEditor
                      initial={line.qty}
                      allowDecimal={item.allowDecimal}
                      onCommit={(v, move) => {
                        if (v !== null) onUpdate(line.itemId, v);
                        const next = move ? lines[i + 1]?.itemId ?? null : null;
                        setEditing(next);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => setEditing(line.itemId)}
                      className="tabular w-full rounded px-2 py-1 text-right hover:bg-white hover:ring-1 hover:ring-neutral-300 disabled:hover:ring-0"
                      aria-label={`${t("qty")} ${n.primary}`}
                    >
                      {formatQty(line.qty, item.allowDecimal)}
                      {line.prevQty !== undefined && (
                        <span className="block text-[11px] leading-tight text-amber-700" data-testid="was-value">
                          {t("wasValue", { v: formatQty(line.prevQty, item.allowDecimal) })}
                        </span>
                      )}
                    </button>
                  )}
                </td>
                <td className="border-b border-neutral-100 px-2 py-1">
                  {!readOnly && (
                    <div className="flex justify-end gap-1">
                      {line.needsReview && (
                        <button
                          type="button"
                          onClick={() => onConfirm(line.itemId)}
                          title={t("confirm")}
                          aria-label={`${t("confirm")} ${n.primary}`}
                          className="rounded px-2 py-1 text-emerald-700 hover:bg-emerald-50"
                        >
                          ✓
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDelete(line.itemId)}
                        title={t("delete")}
                        aria-label={`${t("delete")} ${n.primary}`}
                        className="rounded px-2 py-1 text-neutral-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function QtyEditor({
  initial,
  allowDecimal,
  onCommit,
}: {
  initial: number;
  allowDecimal: boolean;
  onCommit: (v: number | null, moveDown: boolean) => void;
}) {
  const { t } = useI18n();
  const [val, setVal] = useState(String(initial));
  const [err, setErr] = useState<string | null>(null);
  const done = useRef(false);

  function commit(moveDown: boolean) {
    if (done.current) return;
    const r = parseQty(val, allowDecimal);
    if (!r.ok) {
      setErr(t(`qtyErr_${r.error}` as MsgKey));
      return false;
    }
    done.current = true;
    onCommit(r.value, moveDown);
    return true;
  }

  return (
    <div className="relative">
      <input
        autoFocus
        data-testid="qty-editor"
        inputMode="decimal"
        value={val}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setVal(sanitizeQtyInput(e.target.value, allowDecimal));
          setErr(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(true);
          } else if (e.key === "Escape") {
            done.current = true;
            onCommit(null, false);
          }
        }}
        onBlur={() => {
          if (done.current) return; // already committed via Enter/Escape
          if (!commit(false)) {
            done.current = true;
            onCommit(null, false); // invalid on blur → revert
          }
        }}
        aria-invalid={!!err}
        className={`tabular w-full rounded border px-2 py-1 text-right outline-none focus:ring-2 ${err ? "border-red-400 focus:ring-red-200" : "border-brand focus:ring-brand/20"}`}
      />
      {err && <div role="alert" className="absolute right-0 top-full z-10 mt-0.5 whitespace-nowrap rounded bg-red-600 px-2 py-0.5 text-xs text-white">{err}</div>}
    </div>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
