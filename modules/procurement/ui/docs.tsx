"use client";
import { useBusiness } from "@/modules/identity/client";
import { formatDay, formatNumber, formatRupees, itemNames, msg, type OrgDTO, Rich, useI18n, type Vars } from "@/modules/platform/client";
import type { GrnDTO, PoDTO } from "../types";
import type { ItemDTO } from "@/modules/catalog/client";
import type { SupplierDTO } from "@/modules/parties/client";

/** Printable purchase order / material receipt, plus the WhatsApp text for each. Plain and readable. */

export const rupees = formatRupees;

export const PO_STATUS: Record<PoDTO["status"], { label: string; cls: string }> = {
  draft: { label: msg("Not sent yet"), cls: "bg-neutral-100 text-neutral-700" },
  ordered: { label: msg("Ordered — waiting"), cls: "bg-sky-50 text-sky-800" },
  partly_received: { label: msg("Partly received"), cls: "bg-amber-50 text-amber-800" },
  received: { label: msg("Complete"), cls: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: msg("Cancelled"), cls: "bg-neutral-100 text-neutral-400 line-through" },
};

function Letterhead({ org, title, no, date }: { org: OrgDTO; title: string; no: string; date: string }) {
  const { locale } = useI18n();
  return (
    <header className="mb-5 flex items-start justify-between border-b-2 border-neutral-800 pb-3">
      <div>
        <div className="text-lg font-bold">{org.name}</div>
        {org.nameLocal && <div className="text-sm text-neutral-600">{org.nameLocal}</div>}
      </div>
      <div className="text-right">
        <div className="text-xl font-bold uppercase tracking-wide">{title}</div>
        <div className="font-mono text-sm">{no}</div>
        <div className="text-sm text-neutral-600">{formatDay(date, locale)}</div>
      </div>
    </header>
  );
}

export function PoDoc({ po, org, supplier, items }: { po: PoDTO; org: OrgDTO; supplier?: SupplierDTO; items: Map<number, ItemDTO> }) {
  const { tr, locale } = useI18n();
  const total = po.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
  return (
    <article className="mx-auto max-w-3xl bg-white p-8 text-sm" data-testid="po-doc">
      <Letterhead org={org} title={tr("Purchase order")} no={po.poNo} date={po.orderDate} />
      <section className="mb-4 grid grid-cols-2 gap-4">
        <div>
          <div className="text-xs uppercase text-neutral-500">{tr("To (vendor)")}</div>
          <div className="font-semibold">{supplier?.name}</div>
          {supplier?.contactPerson && <div>{supplier.contactPerson}</div>}
          {supplier?.phone && <div>📞 {supplier.phone}</div>}
          {supplier?.address && <div className="text-neutral-600">{supplier.address}</div>}
          {supplier?.gstin && <div className="text-neutral-600">GSTIN {supplier.gstin}</div>}
        </div>
        <div className="text-right">
          {po.expectedDate && <div><Rich text="Please deliver by {date}" parts={{ date: <b>{formatDay(po.expectedDate, locale)}</b> }} /></div>}
          <div className="text-neutral-600">{tr("Status:")} {tr(PO_STATUS[po.status].label)}</div>
        </div>
      </section>
      <ItemsTable rows={po.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, extra: l.receivedQty ? tr("received {qty}", { qty: formatNumber(l.receivedQty, 3) }) : "" }))} items={items} total={total} />
      {po.notes && <p className="mt-3"><b>{tr("Notes:")}</b> {po.notes}</p>}
      <Signatures left={tr("Prepared by")} right={tr("Authorised signatory")} />
    </article>
  );
}

export function ReceiptDoc({ grn, org, supplier, items }: { grn: GrnDTO; org: OrgDTO; supplier?: SupplierDTO; items: Map<number, ItemDTO> }) {
  const { tr, locale } = useI18n();
  const { w, trade } = useBusiness();
  const donation = grn.source === "donor";
  const total = grn.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
  // a trader keeps this for himself: no batch numbers or signature lines
  const extra = (l: GrnDTO["lines"][number]) =>
    [trade ? "" : tr("lot {no}", { no: l.lotNo }), l.expiryDate ? tr("use by {date}", { date: formatDay(l.expiryDate, locale) }) : ""].filter(Boolean).join(" · ");
  return (
    <article className="mx-auto max-w-3xl bg-white p-8 text-sm" data-testid="receipt-doc">
      <Letterhead org={org} title={donation ? tr("Donation receipt") : w("receiptTitle")} no={grn.grnNo} date={grn.receivedOn} />
      <section className="mb-4 grid grid-cols-2 gap-4">
        <div>
          <div className="text-xs uppercase text-neutral-500">{donation ? tr("Received with thanks from") : tr("Received from (vendor)")}</div>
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
          {grn.poNo && <div><Rich text="Against order {no}" parts={{ no: <b className="font-mono">{grn.poNo}</b> }} /></div>}
          {grn.invoiceNo && <div><Rich text="Vendor bill no. {no}" parts={{ no: <b>{grn.invoiceNo}</b> }} /></div>}
          <div className="text-neutral-600">{tr("Entered by {name}", { name: grn.createdBy })}</div>
        </div>
      </section>
      <ItemsTable
        rows={grn.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, rate: l.rate, extra: extra(l) }))}
        items={items}
        total={total}
        rateLabel={donation ? "Est. value / unit" : "Rate"}
      />
      {grn.notes && <p className="mt-3"><b>{tr("Notes:")}</b> {grn.notes}</p>}
      {donation && <p className="mt-4 italic">{total ? tr("We gratefully acknowledge the above material received as a donation (estimated value {value}). May the blessings be with you and your family.", { value: rupees(total) }) : tr("We gratefully acknowledge the above material received as a donation. May the blessings be with you and your family.")}</p>}
      {!trade && <Signatures left={w("receivedBy")} right={tr("Authorised signatory")} />}
    </article>
  );
}

function ItemsTable({ rows, items, total, rateLabel = "Rate" }: { rows: { itemId: number; qty: number; rate: number | null; extra: string }[]; items: Map<number, ItemDTO>; total: number; rateLabel?: string }) {
  const { tr, lang, unitLabel } = useI18n();
  const anyRate = rows.some((r) => r.rate);
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-y border-neutral-400 text-left text-xs uppercase">
          <th className="py-1.5 pr-2">#</th>
          <th className="py-1.5">{tr("Item")}</th>
          <th className="py-1.5 text-right">{tr("Quantity")}</th>
          {anyRate && <th className="py-1.5 text-right">{tr(rateLabel)}</th>}
          {anyRate && <th className="py-1.5 text-right">{tr("Amount")}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const it = items.get(r.itemId);
          return (
            <tr key={i} className="border-b border-neutral-200 align-top">
              <td className="py-1.5 pr-2">{i + 1}</td>
              <td className="py-1.5">
                <div className="font-medium">{it ? itemNames(it, lang).primary : undefined}{it && itemNames(it, lang).secondary ? <span className="ml-2 font-normal text-neutral-500">{itemNames(it, lang).secondary}</span> : null}</div>
                {r.extra && <div className="text-xs text-neutral-500">{r.extra}</div>}
              </td>
              <td className="tabular whitespace-nowrap py-1.5 pl-3 text-right">{formatNumber(r.qty, 3)} {it ? unitLabel(it.unit) : undefined}</td>
              {anyRate && <td className="tabular whitespace-nowrap py-1.5 pl-3 text-right">{r.rate != null ? rupees(r.rate) : "—"}</td>}
              {anyRate && <td className="tabular whitespace-nowrap py-1.5 pl-3 text-right">{r.rate != null ? rupees(r.qty * r.rate) : "—"}</td>}
            </tr>
          );
        })}
      </tbody>
      {anyRate && (
        <tfoot>
          <tr className="font-semibold">
            <td colSpan={4} className="py-2 text-right">{tr("Total")}</td>
            <td className="tabular whitespace-nowrap py-2 pl-3 text-right">{rupees(total)}</td>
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

type Tr = (text: string, vars?: Vars) => string;
export interface TextEnv { tr: Tr; locale: string; lang: string; unitLabel: (code: string) => string }

export function poText(po: PoDTO, org: OrgDTO, supplier: SupplierDTO | undefined, items: Map<number, ItemDTO>, { tr, locale, lang, unitLabel }: TextEnv) {
  const name = (id: number) => { const it = items.get(id); return it ? itemNames(it, lang).primary : undefined; };
  return [
    `*${tr("Purchase order {no}", { no: po.poNo })}*`,
    tr("From: {name}", { name: org.name }),
    supplier ? tr("To: {name}", { name: supplier.name }) : "",
    "",
    ...po.lines.map((l, i) => `${i + 1}. ${name(l.itemId)} — *${formatNumber(l.qty, 3)} ${unitLabel(items.get(l.itemId)?.unit ?? "")}*${l.rate ? ` @ ₹${l.rate}` : ""}`),
    "",
    po.expectedDate ? tr("Please deliver by {date}.", { date: formatDay(po.expectedDate, locale) }) : tr("Please confirm delivery date."),
    po.notes ?? "",
    tr("Thank you 🙏"),
  ]
    .filter((x, i, a) => x !== "" || a[i - 1] !== "")
    .join("\n");
}

export function receiptText(grn: GrnDTO, org: OrgDTO, supplier: SupplierDTO | undefined, items: Map<number, ItemDTO>, { tr, locale, lang, unitLabel }: TextEnv, trade = false) {
  const donation = grn.source === "donor";
  const total = grn.lines.reduce((s, l) => s + l.qty * (l.rate ?? 0), 0);
  const name = (id: number) => { const it = items.get(id); return it ? itemNames(it, lang).primary : undefined; };
  const vendor = `${supplier?.name ?? ""}${grn.poNo ? ` (${tr("order {no}", { no: grn.poNo })})` : ""}${grn.invoiceNo ? `, ${tr("bill {no}", { no: grn.invoiceNo })}` : ""}`;
  return [
    `*${org.name}*`,
    donation ? `🙏 *${tr("Donation received — {no}", { no: grn.grnNo })}*` : trade ? `*${tr("Stock received: {no}", { no: grn.grnNo })}*` : `*${tr("Material received — {no}", { no: grn.grnNo })}*`,
    tr("Date: {date}", { date: formatDay(grn.receivedOn, locale) }),
    donation ? tr("Donor: {name}", { name: grn.donor?.name ?? "" }) : tr("Vendor: {name}", { name: vendor }),
    "",
    ...grn.lines.map((l, i) => `${i + 1}. ${name(l.itemId)} — ${formatNumber(l.qty, 3)} ${unitLabel(items.get(l.itemId)?.unit ?? "")}`),
    total ? `\n${donation ? tr("Estimated value: {value}", { value: rupees(total) }) : tr("Value: {value}", { value: rupees(total) })}` : "",
    donation ? `\n${tr("With gratitude and blessings.")}` : "",
  ].join("\n");
}
