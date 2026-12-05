"use client";
import { formatNumber, formatRupees, type OrgDTO } from "@/modules/platform/client";
import type { GrnDTO, PoDTO } from "../types";
import type { ItemDTO } from "@/modules/catalog/client";
import type { SupplierDTO } from "@/modules/parties/client";

/** Printable purchase order / material receipt, plus the WhatsApp text for each. Plain and readable. */

export const rupees = formatRupees;
export const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export const PO_STATUS: Record<PoDTO["status"], { label: string; cls: string }> = {
  draft: { label: "Not sent yet", cls: "bg-neutral-100 text-neutral-700" },
  ordered: { label: "Ordered — waiting", cls: "bg-sky-50 text-sky-800" },
  partly_received: { label: "Partly received", cls: "bg-amber-50 text-amber-800" },
  received: { label: "Complete", cls: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Cancelled", cls: "bg-neutral-100 text-neutral-400 line-through" },
};

function Letterhead({ org, title, no, date }: { org: OrgDTO; title: string; no: string; date: string }) {
  return (
    <header className="mb-5 flex items-start justify-between border-b-2 border-neutral-800 pb-3">
      <div>
        <div className="text-lg font-bold">{org.name}</div>
        {org.nameLocal && <div className="text-sm text-neutral-600">{org.nameLocal}</div>}
      </div>
      <div className="text-right">
        <div className="text-xl font-bold uppercase tracking-wide">{title}</div>
        <div className="font-mono text-sm">{no}</div>
        <div className="text-sm text-neutral-600">{fmtDate(date)}</div>
      </div>
    </header>
  );
}

export function PoDoc({ po, org, supplier, items }: { po: PoDTO; org: OrgDTO; supplier?: SupplierDTO; items: Map<number, ItemDTO> }) {
  const total = po.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
  return (
    <article className="mx-auto max-w-3xl bg-white p-8 text-sm" data-testid="po-doc">
      <Letterhead org={org} title="Purchase order" no={po.poNo} date={po.orderDate} />
      <section className="mb-4 grid grid-cols-2 gap-4">
        <div>
          <div className="text-xs uppercase text-neutral-500">To (vendor)</div>
          <div className="font-semibold">{supplier?.name}</div>
          {supplier?.contactPerson && <div>{supplier.contactPerson}</div>}
          {supplier?.phone && <div>📞 {supplier.phone}</div>}
          {supplier?.address && <div className="text-neutral-600">{supplier.address}</div>}
          {supplier?.gstin && <div className="text-neutral-600">GSTIN {supplier.gstin}</div>}
        </div>
        <div className="text-right">
          {po.expectedDate && <div>Please deliver by <b>{fmtDate(po.expectedDate)}</b></div>}
          <div className="text-neutral-600">Status: {PO_STATUS[po.status].label}</div>
        </div>
      </section>
      <ItemsTable rows={po.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, extra: l.receivedQty ? `received ${formatNumber(l.receivedQty, 3)}` : "" }))} items={items} total={total} />
      {po.notes && <p className="mt-3"><b>Notes:</b> {po.notes}</p>}
      <Signatures left="Prepared by" right="Authorised signatory" />
    </article>
  );
}

export function ReceiptDoc({ grn, org, supplier, items }: { grn: GrnDTO; org: OrgDTO; supplier?: SupplierDTO; items: Map<number, ItemDTO> }) {
  const donation = grn.source === "donor";
  const total = grn.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
  return (
    <article className="mx-auto max-w-3xl bg-white p-8 text-sm" data-testid="receipt-doc">
      <Letterhead org={org} title={donation ? "Donation receipt" : "Material receipt"} no={grn.grnNo} date={grn.receivedOn} />
      <section className="mb-4 grid grid-cols-2 gap-4">
        <div>
          <div className="text-xs uppercase text-neutral-500">{donation ? "Received with thanks from" : "Received from (vendor)"}</div>
          <div className="font-semibold">{donation ? grn.donor?.name : supplier?.name}</div>
          {donation ? (
            <>
              {grn.donor?.phone && <div>📞 {grn.donor.phone}</div>}
              {grn.donor?.address && <div className="text-neutral-600">{grn.donor.address}</div>}
              {grn.donor?.pan && <div className="text-neutral-600">PAN {grn.donor.pan}</div>}
            </>
          ) : (
            <>
              {supplier?.phone && <div>📞 {supplier.phone}</div>}
              {supplier?.gstin && <div className="text-neutral-600">GSTIN {supplier.gstin}</div>}
            </>
          )}
        </div>
        <div className="text-right">
          {grn.poNo && <div>Against order <b className="font-mono">{grn.poNo}</b></div>}
          {grn.invoiceNo && <div>Vendor bill no. <b>{grn.invoiceNo}</b></div>}
          <div className="text-neutral-600">Entered by {grn.createdBy}</div>
        </div>
      </section>
      <ItemsTable
        rows={grn.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, extra: `lot ${l.lotNo}${l.expiryDate ? ` · use by ${fmtDate(l.expiryDate)}` : ""}` }))}
        items={items}
        total={total}
        rateLabel={donation ? "Est. value / unit" : "Rate"}
      />
      {grn.notes && <p className="mt-3"><b>Notes:</b> {grn.notes}</p>}
      {donation && <p className="mt-4 italic">We gratefully acknowledge the above material received as a donation{total ? ` (estimated value ${rupees(total)})` : ""}. May the blessings be with you and your family.</p>}
      <Signatures left="Received by (store)" right="Authorised signatory" />
    </article>
  );
}

function ItemsTable({ rows, items, total, rateLabel = "Rate" }: { rows: { itemId: number; qty: number; rate: number | null; extra: string }[]; items: Map<number, ItemDTO>; total: number; rateLabel?: string }) {
  const anyRate = rows.some((r) => r.rate);
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-y border-neutral-400 text-left text-xs uppercase">
          <th className="py-1.5 pr-2">#</th>
          <th className="py-1.5">Item</th>
          <th className="py-1.5 text-right">Quantity</th>
          {anyRate && <th className="py-1.5 text-right">{rateLabel}</th>}
          {anyRate && <th className="py-1.5 text-right">Amount</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const it = items.get(r.itemId);
          return (
            <tr key={i} className="border-b border-neutral-200 align-top">
              <td className="py-1.5 pr-2">{i + 1}</td>
              <td className="py-1.5">
                <div className="font-medium">{it?.name}{it?.nameLocal ? <span className="ml-2 font-normal text-neutral-500">{it.nameLocal}</span> : null}</div>
                {r.extra && <div className="text-xs text-neutral-500">{r.extra}</div>}
              </td>
              <td className="tabular py-1.5 text-right">{formatNumber(r.qty, 3)} {it?.unit}</td>
              {anyRate && <td className="tabular py-1.5 text-right">{r.rate != null ? rupees(r.rate) : "—"}</td>}
              {anyRate && <td className="tabular py-1.5 text-right">{r.rate != null ? rupees(r.qty * r.rate) : "—"}</td>}
            </tr>
          );
        })}
      </tbody>
      {anyRate && (
        <tfoot>
          <tr className="font-semibold">
            <td colSpan={4} className="py-2 text-right">Total</td>
            <td className="tabular py-2 text-right">{rupees(total)}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function Signatures({ left, right }: { left: string; right: string }) {
  return (
    <div className="mt-14 flex justify-between text-xs text-neutral-600">
      <div className="w-48 border-t border-neutral-400 pt-1 text-center">{left}</div>
      <div className="w-48 border-t border-neutral-400 pt-1 text-center">{right}</div>
    </div>
  );
}

export function poText(po: PoDTO, org: OrgDTO, supplier: SupplierDTO | undefined, items: Map<number, ItemDTO>) {
  return [
    `*Purchase order ${po.poNo}*`,
    `From: ${org.name}`,
    supplier ? `To: ${supplier.name}` : "",
    "",
    ...po.lines.map((l, i) => `${i + 1}. ${items.get(l.itemId)?.name} — *${formatNumber(l.qty, 3)} ${items.get(l.itemId)?.unit}*${l.rate ? ` @ ₹${l.rate}` : ""}`),
    "",
    po.expectedDate ? `Please deliver by ${fmtDate(po.expectedDate)}.` : "Please confirm delivery date.",
    po.notes ?? "",
    "Thank you 🙏",
  ]
    .filter((x, i, a) => x !== "" || a[i - 1] !== "")
    .join("\n");
}

export function receiptText(grn: GrnDTO, org: OrgDTO, supplier: SupplierDTO | undefined, items: Map<number, ItemDTO>) {
  const donation = grn.source === "donor";
  const total = grn.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
  return [
    `*${org.name}*`,
    donation ? `🙏 *Donation received — ${grn.grnNo}*` : `*Material received — ${grn.grnNo}*`,
    `Date: ${fmtDate(grn.receivedOn)}`,
    donation ? `Donor: ${grn.donor?.name}` : `Vendor: ${supplier?.name ?? ""}${grn.poNo ? ` (order ${grn.poNo})` : ""}${grn.invoiceNo ? `, bill ${grn.invoiceNo}` : ""}`,
    "",
    ...grn.lines.map((l, i) => `${i + 1}. ${items.get(l.itemId)?.name} — ${formatNumber(l.qty, 3)} ${items.get(l.itemId)?.unit}`),
    total ? `\n${donation ? "Estimated value" : "Value"}: ${rupees(total)}` : "",
    donation ? "\nWith gratitude and blessings." : "",
  ].join("\n");
}
