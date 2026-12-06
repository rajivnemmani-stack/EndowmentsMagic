"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { msg, useI18n, useJson } from "@/modules/platform/client";
import { BillSheet, BillsList } from "./BillsList";
import { CustomerSheet, CustomersTab, GroupsSheet, NewCustomerSheet } from "./Customers";
import { TradeHome } from "./TradeHome";
import type { Setup } from "./kit";
import { NewBill } from "./NewBill";
import { ReceiveMoney } from "./ReceiveMoney";
import { ResellersTab } from "./Resellers";

type Tab = "home" | "bills" | "customers" | "resellers";
const TABS: [Tab, string][] = [["home", msg("Home")], ["bills", msg("Bills")], ["customers", msg("Customers")], ["resellers", msg("Resellers")]];

/** Open panels live in the address (so the phone's back button closes them and a link can open one). */
export interface Nav {
  /** open a panel or switch tab, keeping the rest */
  go: (patch: Record<string, string | number | null>) => void;
  /** after a save: fetch the shared lists again */
  refresh: () => void;
  /** bumps on every refresh, for lists that load on their own */
  rev: number;
}

/**
 * The trader's screen: Home (how the business is doing), Bills, Customers (who owes what, money
 * received, promises, price groups) and Resellers. Made for a phone first.
 */
export function BillsScreen() {
  const { tr } = useI18n();
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab: Tab = TABS.find(([t]) => t === sp.get("tab"))?.[0] ?? "home";
  const [rev, setRev] = useState(0);
  const refresh = useCallback(() => setRev((r) => r + 1), []);
  const { data: setup, error, reload } = useJson<Setup>("/api/bills/setup");
  const refreshAll = useCallback(() => {
    refresh();
    void reload();
  }, [refresh, reload]);

  const go = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(sp.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, String(v));
      }
      if (next.get("tab") === "home") next.delete("tab");
      const q = next.toString();
      const opening = Object.values(patch).some((v) => v !== null) && !("tab" in patch);
      (opening ? router.push : router.replace)(`${path}${q ? `?${q}` : ""}`, { scroll: false });
    },
    [sp, router, path],
  );
  const nav: Nav = { go, refresh: refreshAll, rev };
  const num = (k: string) => (Number(sp.get(k)) > 0 ? Number(sp.get(k)) : null);
  const billId = num("bill");
  const customerId = num("customer");
  const action = sp.get("new");
  const sheetOpen = billId !== null || customerId !== null || action !== null || sp.has("groups");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={`shrink-0 border-b border-neutral-200 bg-white ${sheetOpen ? "print:hidden" : ""}`}>
        <div role="tablist" aria-label={tr("Bills")} className="mx-auto flex w-full max-w-5xl px-1 text-sm">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go({ tab: k, bill: null, customer: null, new: null, groups: null, filter: null })} data-testid={`trade-tab-${k}`}
              className={`min-w-0 flex-1 truncate border-b-2 px-2 py-3 sm:flex-none sm:px-3 ${tab === k ? "border-brand font-semibold text-brand" : "border-transparent text-neutral-600 hover:text-neutral-900"}`}>
              {tr(label)}
            </button>
          ))}
        </div>
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto ${sheetOpen ? "print:hidden" : ""}`}>
        {error && !setup && <p role="alert" className="m-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{tr(error)}</p>}
        {tab === "home" && <TradeHome nav={nav} setup={setup} />}
        {tab === "bills" && <BillsList nav={nav} setup={setup} />}
        {tab === "customers" && <CustomersTab nav={nav} setup={setup} />}
        {tab === "resellers" && <ResellersTab nav={nav} setup={setup} />}
      </div>

      {setup && action === "bill" && <NewBill setup={setup} customerId={customerId} onClose={() => go({ new: null })} onSaved={(id) => { refreshAll(); go({ new: null, customer: null, bill: id }); }} />}
      {setup && action === "money" && <ReceiveMoney setup={setup} customerId={null} onClose={() => go({ new: null })} onSaved={refreshAll} />}
      {setup && action === "customer" && <NewCustomerSheet setup={setup} onClose={() => go({ new: null })} onSaved={(id) => { refreshAll(); go({ new: null, customer: id }); }} />}
      {setup && sp.has("groups") && <GroupsSheet setup={setup} nav={nav} onClose={() => go({ groups: null })} />}
      {setup && customerId !== null && action === null && <CustomerSheet key={customerId} id={customerId} setup={setup} nav={nav} onClose={() => go({ customer: null })} />}
      {billId !== null && <BillSheet key={billId} id={billId} setup={setup} nav={nav} onClose={() => go({ bill: null })} />}
    </div>
  );
}
