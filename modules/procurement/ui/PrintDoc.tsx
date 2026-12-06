"use client";
import { useEffect, useMemo } from "react";
import { useMasters } from "@/modules/catalog/client";
import { useI18n, useJson } from "@/modules/platform/client";
import { RequirePermission } from "@/modules/identity/client";
import type { GrnDTO, PoDTO } from "../types";
import { PoDoc, ReceiptDoc } from "./docs";

/** Clean, printable page for one order or receipt; opens the print dialog by itself. */
export function PrintDoc({ kind, id }: { kind: "order" | "receipt"; id: number }) {
  return (
    <RequirePermission permission="purchases.view">
      <Doc kind={kind} id={id} />
    </RequirePermission>
  );
}

function Doc({ kind, id }: { kind: "order" | "receipt"; id: number }) {
  const { data } = useMasters();
  const { tr } = useI18n();
  const { data: doc, error: err } = useJson<{ order?: PoDTO; receipt?: GrnDTO }>(kind === "order" ? `/api/purchases/orders/${id}` : `/api/purchases/receipts/${id}`);
  const po = (kind === "order" && doc?.order) || null;
  const grn = (kind === "receipt" && doc?.receipt) || null;
  const items = useMemo(() => new Map((data?.items ?? []).map((i) => [i.id, i])), [data]);
  const ready = !!data && !!(po || grn);
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => window.print(), 300);
    return () => clearTimeout(id);
  }, [ready]);
  if (err) return <p className="p-8 text-red-700">{tr(err)}</p>;
  if (!ready) return <p className="p-8 text-neutral-500">{tr("Preparing…")}</p>;
  const supplier = data.suppliers.find((s) => s.id === (po?.supplierId ?? grn?.supplierId));
  return (
    <div className="min-h-dvh bg-neutral-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-3 flex max-w-3xl justify-end gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className="rounded bg-neutral-800 px-4 py-2 text-sm text-white">{tr("🖨 Print / Save as PDF")}</button>
        <button type="button" onClick={() => window.close()} className="rounded border border-neutral-300 bg-white px-4 py-2 text-sm">{tr("Close")}</button>
      </div>
      {po ? <PoDoc po={po} org={data.org} supplier={supplier} items={items} /> : <ReceiptDoc grn={grn!} org={data.org} supplier={supplier} items={items} />}
    </div>
  );
}
