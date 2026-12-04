import { Suspense } from "react";
import QRCode from "qrcode";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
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
  encodeFormQr,
  paginate,
  qtyBox,
  rowY,
} from "@/lib/form-layout";
import { currentActor } from "@/lib/auth";
import { getOrCreateSheet } from "@/lib/repo";
import { isPeriod } from "@/lib/totals";
import { PrintToolbar } from "./print-toolbar";

const mm = (v: number) => `${v}mm`;
/** Printed-form wording in the organization's local language (English is always printed too). */
const FORM_TEXT: Record<string, { title: string; item: string; unit: string; qty: string; instr: string; prepared: string; sign: string; date: string }> = {
  te: {
    title: "అమ్మకాల అంచనా",
    item: "వస్తువు",
    unit: "కొలత",
    qty: "పరిమాణం",
    instr: "పరిమాణాన్ని పెట్టెలో స్పష్టంగా అంకెల్లో రాయండి (ఉదా. 5000 లేదా 120.5). అవసరం లేని వస్తువుకు ఖాళీగా వదలండి.",
    prepared: "తయారు చేసినవారు",
    sign: "సంతకం",
    date: "తేదీ",
  },
};

/** "local / English", or just English when the org has no local language (or no translation yet). */
function both(local: string | undefined | null, en: string) {
  return local ? `${local} / ${en}` : en;
}

function monthLabel(period: string, lang: string | null) {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(y, m - 1, 1);
  const en = d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const local = lang ? d.toLocaleDateString(`${lang}-IN`, { month: "long", year: "numeric" }) : null;
  return local && local !== en ? `${local} · ${en}` : en;
}

async function FormPages({ params }: { params: Promise<{ period: string }> }) {
  await connection(); // per-request: reads (and may create) the sheet in the database
  const { period } = await params;
  if (!isPeriod(period)) notFound();
  const me = await currentActor();
  if (!me) redirect(`/login?next=/forms/${period}`);
  if (!me.permissions.has("projections.view")) return <p className="p-8 text-center">Your role does not allow printing projection forms.</p>;
  const { org, units, items, sheet } = await getOrCreateSheet(period, me.username);
  const pages = paginate(items);
  const month = monthLabel(period, org.localLanguage);
  const L = org.localLanguage ? FORM_TEXT[org.localLanguage] : undefined;
  const unitById = new Map(units.map((u) => [u.id, u]));
  const title = org.labels.appTitle?.en ?? "Sales Projection";
  const titleLocal = org.localLanguage ? (org.labels.appTitle?.[org.localLanguage] ?? L?.title) : undefined;

  const qrs = await Promise.all(
    pages.map((rows, p) =>
      QRCode.toString(
        encodeFormQr({ sheetId: sheet.id, period, page: p + 1, pages: pages.length, itemIds: rows.map((r) => r.id) }),
        { type: "svg", margin: 0, errorCorrectionLevel: "M" },
      ),
    ),
  );

  return (
    <>
      <PrintToolbar period={period} />
      {pages.map((rows, p) => (
        <section key={p} className="form-page" aria-label={`Form page ${p + 1}`}>
          {/* SVG, not CSS background: browsers drop backgrounds when "Background graphics" is off */}
          <svg className="abs" style={{ left: 0, top: 0, width: mm(PAGE_W), height: mm(PAGE_H) }}
            viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} aria-hidden>
            {Object.values(MARKERS).map((c, k) => (
              <rect key={k} x={c.x - MARKER_SIZE / 2} y={c.y - MARKER_SIZE / 2} width={MARKER_SIZE} height={MARKER_SIZE} fill="#000" />
            ))}
          </svg>

          <div className="abs" style={{ left: mm(QR.x), top: mm(QR.y), width: mm(QR.size), height: mm(QR.size) }}
            dangerouslySetInnerHTML={{ __html: qrs[p] }} />

          <div className="abs" style={{ left: mm(HEADER.x), top: mm(HEADER.y), width: mm(HEADER.w) }}>
            <div className="flex items-center gap-[3mm]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {org.logoUrl && <img src={org.logoUrl} alt="" style={{ width: mm(12), height: mm(12) }} />}
              <div>
                <div className="text-[14pt] font-semibold leading-tight">{org.nameLocal ?? org.name}</div>
                {org.nameLocal && <div className="text-[10pt] leading-tight">{org.name}</div>}
              </div>
            </div>
            <div className="mt-[3mm] text-[12pt] font-semibold">
              {titleLocal ? `${titleLocal} · ${title}` : title}
            </div>
            <div className="text-[11pt]">
              {month}
              <span className="ml-[4mm] text-[9pt] text-neutral-600">
                Page {p + 1}/{pages.length} · Sheet #{sheet.id}
              </span>
            </div>
          </div>

          <div className="abs text-[8pt] leading-snug text-neutral-700"
            style={{ left: mm(COLS.sno.x), top: mm(INSTRUCTIONS_Y), width: mm(166) }}>
            {L && <div>{L.instr}</div>}
            <div>Write the quantity in the box in digits (e.g. 5000 or 120.5). Leave it empty if not needed. Photograph the whole page.</div>
          </div>

          {/* table head */}
          <div className="abs flex border-y border-black text-[8.5pt] font-semibold"
            style={{ left: mm(COLS.sno.x), top: mm(TABLE_HEAD.y), width: mm(COLS.qty.x + COLS.qty.w - COLS.sno.x), height: mm(TABLE_HEAD.h) }}>
            <div style={{ width: mm(COLS.sno.w) }} className="flex items-center justify-center">#</div>
            <div style={{ width: mm(COLS.item.w) }} className="flex items-center">{both(L?.item, "Item")}</div>
            <div style={{ width: mm(COLS.unit.w) }} className="flex items-center whitespace-nowrap">{both(L?.unit, "Unit")}</div>
            <div style={{ width: mm(COLS.qty.w) }} className="flex items-center justify-center">{both(L?.qty, "Quantity")}</div>
          </div>

          {rows.map((item, i) => (
            <div key={item.id}>
              <div className="abs flex border-b border-neutral-300 text-[10pt]"
                style={{ left: mm(COLS.sno.x), top: mm(rowY(i)), width: mm(COLS.qty.x + COLS.qty.w - COLS.sno.x), height: mm(ROW_H) }}>
                <div style={{ width: mm(COLS.sno.w) }} className="flex items-center justify-center text-[9pt]">{p * ROWS_PER_PAGE + i + 1}</div>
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
            <span>{both(L?.date, "Date")}: __________</span>
          </div>
        </section>
      ))}
    </>
  );
}

export default function FormPage({ params }: PageProps<"/forms/[period]">) {
  return (
    <main className="print-root">
      <style>{`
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
      `}</style>
      <Suspense fallback={<p className="p-8 text-center">Preparing form…</p>}>
        <FormPages params={params} />
      </Suspense>
    </main>
  );
}
