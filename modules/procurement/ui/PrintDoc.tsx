"use client";
import { useEffect, useMemo, useState } from "react";
import { useMasters } from "@/modules/catalog/client";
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
  const [po, setPo] = useState<PoDTO | null>(null);
  const [grn, setGrn] = useState<GrnDTO | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const items = useMemo(() => new Map((data?.items ?? []).map((i) => [i.id, i])), [data]);
  useEffect(() => {
    void fetch(kind === "order" ? `/api/purchases/orders/${id}` : `/api/purchases/receipts/${id}`).then(async (r) => {
      const b = await r.json();
      if (!r.ok) return setErr(b.message);
      if (kind === "order") setPo(b.order);
      else setGrn(b.receipt);
    });
  }, [kind, id]);
  const ready = !!data && !!(po || grn);
  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => window.print(), 300);
    return () => clearTimeout(id);
  }, [ready]);
  if (err) return <p className="p-8 text-red-700">{err}</p>;
  if (!ready) return <p className="p-8 text-neutral-500">Preparing…</p>;
  const supplier = data.suppliers.find((s) => s.id === (po?.supplierId ?? grn?.supplierId));
  return (
    <div className="min-h-dvh bg-neutral-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-3 flex max-w-3xl justify-end gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className="rounded bg-neutral-800 px-4 py-2 text-sm text-white">🖨 Print / Save as PDF</button>
        <button type="button" onClick={() => window.close()} className="rounded border border-neutral-300 bg-white px-4 py-2 text-sm">Close</button>
      </div>
      {po ? <PoDoc po={po} org={data.org} supplier={supplier} items={items} /> : <ReceiptDoc grn={grn!} org={data.org} supplier={supplier} items={items} />}
    </div>
  );
}
