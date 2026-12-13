"use client";
import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import { itemNames, useI18n } from "@/modules/platform/client";
import { searchItems } from "../match";
import type { ItemDTO } from "../types";

export interface ItemComboboxHandle {
  focus: () => void;
  clear: () => void;
}

interface Props {
  items: ItemDTO[];
  addedIds: Set<number>;
  selected: ItemDTO | null;
  onSelect: (item: ItemDTO | null) => void;
  disabled?: boolean;
}

/** Typeable dropdown over the item master. Matches English or Telugu names; Tab/Enter picks. */
export const ItemCombobox = forwardRef<ItemComboboxHandle, Props>(function ItemCombobox(
  { items, addedIds, selected, onSelect, disabled },
  ref,
) {
  const { t, lang, unitLabel } = useI18n();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  /** closing on blur waits a moment so a click on an option still lands */
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(blurTimer.current), []);

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    clear: () => {
      setQuery("");
      setOpen(false);
    },
  }));

  const results = useMemo(() => searchItems(query, items).slice(0, 12), [query, items]);
  const display = selected && !open ? itemNames(selected, lang).primary : query;

  function pick(item: ItemDTO | undefined) {
    if (!item) return;
    onSelect(item);
    setQuery(itemNames(item, lang).primary);
    setOpen(false);
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${results[active].id}` : undefined}
        aria-label={t("item")}
        placeholder={t("searchItem")}
        disabled={disabled}
        value={display}
        onChange={(e) => {
          clearTimeout(blurTimer.current); // typing again: an earlier "close on blur" must not shut the list
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
          if (selected) onSelect(null);
        }}
        onFocus={(e) => {
          // back in the box (e.g. right after adding a row): cancel the close that the last blur scheduled
          clearTimeout(blurTimer.current);
          e.target.select();
          if (!selected) setOpen(true);
        }}
        onBlur={() => {
          clearTimeout(blurTimer.current);
          blurTimer.current = setTimeout(() => setOpen(false), 120);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            if (open && results[active]) {
              e.preventDefault();
              pick(results[active]);
              // move straight to the quantity
              (e.currentTarget.closest("tr")?.querySelector("input[data-qty]") as HTMLInputElement | null)?.focus();
            }
          } else if (e.key === "Tab" && !e.shiftKey) {
            if (open && query && results[active]) pick(results[active]); // no preventDefault: focus moves to qty
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className="w-full rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-neutral-100"
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 top-full z-30 mt-1 max-h-72 w-full min-w-72 overflow-auto rounded-md border border-neutral-200 bg-white py-1 text-sm shadow-lg"
        >
          {results.length === 0 && <li className="px-3 py-2 text-neutral-500">{t("noMatch")}</li>}
          {results.map((it, i) => {
            const n = itemNames(it, lang);
            return (
              <li
                key={it.id}
                id={`${listId}-${it.id}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(it);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-1.5 ${i === active ? "bg-brand-soft" : ""}`}
              >
                <span>
                  <span className="font-medium">{n.primary}</span>
                  <span className="ml-2 text-xs text-neutral-500">{n.secondary}</span>
                </span>
                <span className="text-xs text-neutral-400">{addedIds.has(it.id) ? "✓" : unitLabel(it.unit)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
