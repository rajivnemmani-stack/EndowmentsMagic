import {
  COLS,
  FOOTER_Y,
  HEADER,
  INSTRUCTIONS_Y,
  MARKER_SIZE,
  MARKERS,
  PAGE_H,
  PAGE_W,
  QR,
  ROW_H,
  ROWS_PER_PAGE,
  TABLE_HEAD,
  qtyBox,
  rowY,
} from "../form-layout";
import type { ItemDTO, UnitDTO } from "@/modules/catalog/client";
import type { OrgDTO } from "@/modules/platform/client";

/**
 * One printed A4 page of a machine-readable form (projection or daily sales). Geometry comes
 * from lib/form-layout, which the photo reader also uses — keep all drawing here.
 */

const mm = (v: number) => `${v}mm`;

/** Printed-form wording in the organization's local language (English is always printed too). */
const FORM_TEXT: Record<string, { item: string; unit: string; qty: string; sold: string; instr: string; prepared: string; sign: string; date: string }> = {
  te: {
    item: "వస్తువు",
    unit: "కొలత",
    qty: "పరిమాణం",
    sold: "అమ్మినవి",
    instr: "పరిమాణాన్ని పెట్టెలో స్పష్టంగా అంకెల్లో రాయండి (ఉదా. 5000 లేదా 120.5). అవసరం లేని వస్తువుకు ఖాళీగా వదలండి.",
    prepared: "తయారు చేసినవారు",
    sign: "సంతకం",
    date: "తేదీ",
  },
};

/** "local / English", or just English when there is no local wording. */
function both(local: string | undefined | null, en: string) {
  return local ? `${local} / ${en}` : en;
}

export const PRINT_CSS = `
  @page { size: A4 portrait; margin: 0; }
  .print-root { background: #e5e7eb; min-height: 100%; padding: 8mm 0; font-family: var(--font-telugu), var(--font-geist-sans), sans-serif; color: #000; }
  .form-page { position: relative; width: ${PAGE_W}mm; height: ${PAGE_H}mm; margin: 0 auto 8mm; background: #fff; box-shadow: 0 1px 6px rgba(0,0,0,.2); overflow: hidden; }
  .abs { position: absolute; }
  .box { border: 0.35mm solid #444; }
  .abs > svg { width: 100%; height: 100%; display: block; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @media print {
    .print-root { background: #fff; padding: 0; }
    .form-page { margin: 0; box-shadow: none; break-after: page; }
    .no-print { display: none !important; }
  }
`;

export function PaperFormPage({
  org,
  units,
  rows,
  qrSvg,
  pageIndex,
  title,
  subtitle,
  reference,
  qtyLabel,
  dateLine,
}: {
  org: OrgDTO;
  units: UnitDTO[];
  rows: ItemDTO[];
  qrSvg: string;
  pageIndex: number;
  /** e.g. "అమ్మకాల అంచనా · Sales Projection" */
  title: string;
  /** e.g. the month, or the sale date (or a blank line to fill) */
  subtitle: React.ReactNode;
  /** small print after the subtitle, e.g. "Page 1/2 · Sheet #12" */
  reference: string;
  /** column heading for the box */
  qtyLabel: { local?: string; en: string };
  /** label of the footer date blank (the form-filling date) */
  dateLine?: boolean;
}) {
  const L = org.localLanguage ? FORM_TEXT[org.localLanguage] : undefined;
  const unitById = new Map(units.map((u) => [u.id, u]));
  return (
    <section className="form-page" aria-label={`Form page ${pageIndex + 1}`}>
      {/* SVG, not CSS background: browsers drop backgrounds when "Background graphics" is off */}
      <svg className="abs" style={{ left: 0, top: 0, width: mm(PAGE_W), height: mm(PAGE_H) }} viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} aria-hidden>
        {Object.values(MARKERS).map((c, k) => (
          <rect key={k} x={c.x - MARKER_SIZE / 2} y={c.y - MARKER_SIZE / 2} width={MARKER_SIZE} height={MARKER_SIZE} fill="#000" />
        ))}
      </svg>

      <div className="abs" style={{ left: mm(QR.x), top: mm(QR.y), width: mm(QR.size), height: mm(QR.size) }} dangerouslySetInnerHTML={{ __html: qrSvg }} />

      <div className="abs" style={{ left: mm(HEADER.x), top: mm(HEADER.y), width: mm(HEADER.w) }}>
        <div className="flex items-center gap-[3mm]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {org.logoUrl && <img src={org.logoUrl} alt="" style={{ width: mm(12), height: mm(12) }} />}
          <div>
            <div className="text-[14pt] font-semibold leading-tight">{org.nameLocal ?? org.name}</div>
            {org.nameLocal && <div className="text-[10pt] leading-tight">{org.name}</div>}
          </div>
        </div>
        <div className="mt-[3mm] text-[12pt] font-semibold">{title}</div>
        <div className="text-[11pt]">
          {subtitle}
          <span className="ml-[4mm] text-[9pt] text-neutral-600">{reference}</span>
        </div>
      </div>

      <div className="abs text-[8pt] leading-snug text-neutral-700" style={{ left: mm(COLS.sno.x), top: mm(INSTRUCTIONS_Y), width: mm(166) }}>
        {L && <div>{L.instr}</div>}
        <div>Write the quantity in the box in digits (e.g. 5000 or 120.5). Leave it empty if none. Photograph the whole page.</div>
      </div>

      <div className="abs flex border-y border-black text-[8.5pt] font-semibold"
        style={{ left: mm(COLS.sno.x), top: mm(TABLE_HEAD.y), width: mm(COLS.qty.x + COLS.qty.w - COLS.sno.x), height: mm(TABLE_HEAD.h) }}>
        <div style={{ width: mm(COLS.sno.w) }} className="flex items-center justify-center">#</div>
        <div style={{ width: mm(COLS.item.w) }} className="flex items-center">{both(L?.item, "Item")}</div>
        <div style={{ width: mm(COLS.unit.w) }} className="flex items-center whitespace-nowrap">{both(L?.unit, "Unit")}</div>
        <div style={{ width: mm(COLS.qty.w) }} className="flex items-center justify-center">{both(qtyLabel.local, qtyLabel.en)}</div>
      </div>

      {rows.map((item, i) => (
        <div key={item.id}>
          <div className="abs flex border-b border-neutral-300 text-[10pt]"
            style={{ left: mm(COLS.sno.x), top: mm(rowY(i)), width: mm(COLS.qty.x + COLS.qty.w - COLS.sno.x), height: mm(ROW_H) }}>
            <div style={{ width: mm(COLS.sno.w) }} className="flex items-center justify-center text-[9pt]">{pageIndex * ROWS_PER_PAGE + i + 1}</div>
            <div style={{ width: mm(COLS.item.w) }} className="flex items-center gap-[2mm] leading-tight">
              <span className="font-semibold">{item.nameLocal ?? item.name}</span>
              {item.nameLocal && <span className="text-[8.5pt] text-neutral-600">{item.name}</span>}
            </div>
            <div style={{ width: mm(COLS.unit.w) }} className="flex items-center text-[8pt]">{both(unitById.get(item.unitId)?.nameLocal, item.unit)}</div>
          </div>
          <div className="abs box" style={{ left: mm(qtyBox(i).x), top: mm(qtyBox(i).y), width: mm(qtyBox(i).w), height: mm(qtyBox(i).h) }} />
        </div>
      ))}

      <div className="abs flex gap-[10mm] text-[9pt]" style={{ left: mm(COLS.sno.x), top: mm(FOOTER_Y) }}>
        <span>{both(L?.prepared, "Prepared by")}: ____________________</span>
        <span>{both(L?.sign, "Sign")}: ____________</span>
        {dateLine !== false && <span>{both(L?.date, "Date")}: __________</span>}
      </div>
    </section>
  );
}
