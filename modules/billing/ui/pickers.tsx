"use client";
import { useState } from "react";
import { productKey } from "@/modules/catalog/client";
import { useI18n } from "@/modules/platform/client";
import type { CustomerRowDTO } from "../types";
import { matches, Pill, qty, rs, SearchBox, type Product } from "./kit";

/** Find a customer by name, contact or mobile, and tap them. Who owes money comes first. */
export function CustomerPicker({ customers, onPick, groupName }: { customers: CustomerRowDTO[]; onPick: (c: CustomerRowDTO) => void; groupName: (id: number | null) => string | null }) {
  const { tr } = useI18n();
  const [q, setQ] = useState("");
  const shown = customers.filter((c) => c.active && matches(q, c.name, c.contactPerson, c.phone)).slice(0, 30);
  return (
    <div className="space-y-2" data-testid="customer-picker">
      <SearchBox value={q} onChange={setQ} placeholder={tr("Search customer name or mobile")} name="customerSearch" />
      <ul className="divide-y divide-neutral-100 overflow-hidden rounded-xl border border-neutral-200">
        {shown.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onPick(c)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-orange-50">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{c.name}</span>
                <span className="block truncate text-xs text-neutral-500">{[groupName(c.groupId), c.phone].filter(Boolean).join(" · ") || tr("Standard prices")}</span>
              </span>
              {c.balance > 0 && <span className="shrink-0 text-sm tabular-nums text-neutral-700">{tr("owes {amount}", { amount: rs(c.balance) })}</span>}
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-neutral-500">{tr("No customer found.")}</li>}
      </ul>
    </div>
  );
}

/** Tap a product to add it; shows what is in stock and this customer's price. A product in sizes shows them together: tap the size. */
export function ProductPicker({ products, rates, skip, onPick }: { products: Product[]; rates: Record<number, number> | null; skip: number[]; onPick: (p: Product) => void }) {
  const { tr, unitLabel } = useI18n();
  const [q, setQ] = useState("");
  // "500ml" finds "Rose water 500 ml", and an old "Gangajal 1ltr" still finds itself
  const spaced = q.replace(/(\d)([a-zA-Z])/g, "$1 $2");
  const shown = products.filter((p) => !skip.includes(p.id) && (matches(q, p.name, p.nameLocal) || matches(spaced, p.name, p.nameLocal)));
  // sizes of one product, in the order they came
  const groups: Product[][] = [];
  const at = new Map<string, Product[]>();
  for (const p of shown) {
    const key = productKey(p.baseName);
    const g = at.get(key);
    if (g) g.push(p);
    else {
      const ng = [p];
      at.set(key, ng);
      groups.push(ng);
    }
  }
  const stockLine = (p: Product) => (p.onHand > 0 ? tr("{qty} {unit} in stock", { qty: qty(p.onHand), unit: unitLabel(p.unit) }) : tr("None left"));
  return (
    <div className="space-y-2" data-testid="product-picker">
      {products.length > 6 && <SearchBox value={q} onChange={setQ} placeholder={tr("Search product")} name="productSearch" />}
      <ul className="grid gap-2 sm:grid-cols-2">
        {groups.map((g) => {
          if (g.length > 1)
            return (
              <li key={`g-${g[0].id}`} className="rounded-xl border border-neutral-200 bg-white p-2.5 sm:col-span-2" data-testid={`pick-product-${g[0].baseName}`}>
                <div className="mb-2 px-0.5 font-medium">{tr(g[0].baseName)}</div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {[...g].sort((a, b) => a.sizeRank - b.sizeRank).map((p) => {
                    const rate = rates?.[p.id] ?? p.listPrice;
                    return (
                      <button key={p.id} type="button" onClick={() => onPick(p)} data-testid={`pick-${p.name}`}
                        className="rounded-lg border border-neutral-200 px-2.5 py-2 text-left hover:border-brand hover:bg-orange-50">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold">{p.size ?? tr("one size")}</span>
                          {rate !== null && rate !== undefined && <span className="text-sm tabular-nums text-neutral-700">{rs(rate)}</span>}
                        </span>
                        <span className={`block truncate text-xs ${p.onHand > 0 ? "text-neutral-500" : "text-red-700"}`} data-testid="pick-stock">{stockLine(p)}</span>
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          const p = g[0];
          const rate = rates?.[p.id] ?? p.listPrice;
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} data-testid={`pick-${p.name}`}
                className="flex w-full items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-left hover:border-brand hover:bg-orange-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{tr(p.name)}</span>
                  <span className={`block text-xs ${p.onHand > 0 ? "text-neutral-500" : "text-red-700"}`} data-testid="pick-stock">{stockLine(p)}</span>
                </span>
                {rate !== null && rate !== undefined && <Pill tone="grey">{rs(rate)}</Pill>}
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="py-4 text-center text-sm text-neutral-500">{tr("No more products.")}</p>}
    </div>
  );
}
