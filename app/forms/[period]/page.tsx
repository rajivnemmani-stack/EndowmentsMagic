import { Suspense } from "react";
import QRCode from "qrcode";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { encodeFormQr, paginate, PaperFormPage, PRINT_CSS } from "@/modules/capture/client";
import { currentActor } from "@/modules/identity";
import { getOrCreateSheet } from "@/modules/planning";
import { isPeriod } from "@/modules/planning/client";
import { T } from "@/modules/platform/client";
import { PrintToolbar } from "@/app/forms/[period]/print-toolbar";

const TITLE_LOCAL: Record<string, string> = { te: "అమ్మకాల అంచనా" };
const QTY_LOCAL: Record<string, string> = { te: "పరిమాణం" };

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
  if (!me.permissions.has("projections.view")) return <p className="p-8 text-center"><T>Your role does not allow printing projection forms.</T></p>;
  const { org, units, items, sheet } = await getOrCreateSheet(me, period);
  const pages = paginate(items);
  const month = monthLabel(period, org.localLanguage);
  const title = org.labels.appTitle?.en ?? "Sales Projection";
  const titleLocal = org.localLanguage ? (org.labels.appTitle?.[org.localLanguage] ?? TITLE_LOCAL[org.localLanguage]) : undefined;

  const qrs = await Promise.all(
    pages.map((rows, p) =>
      QRCode.toString(
        encodeFormQr({ kind: "projection", sheetId: sheet.id, period, page: p + 1, pages: pages.length, itemIds: rows.map((r) => r.id) }),
        { type: "svg", margin: 0, errorCorrectionLevel: "M" },
      ),
    ),
  );

  return (
    <>
      <PrintToolbar period={period} />
      {pages.map((rows, p) => (
        <PaperFormPage
          key={p}
          org={org}
          units={units}
          rows={rows}
          qrSvg={qrs[p]}
          pageIndex={p}
          title={titleLocal ? `${titleLocal} · ${title}` : title}
          subtitle={month}
          reference={`Page ${p + 1}/${pages.length} · Sheet #${sheet.id}`}
          qtyLabel={{ local: org.localLanguage ? QTY_LOCAL[org.localLanguage] : undefined, en: "Quantity" }}
        />
      ))}
    </>
  );
}

export default function FormPage({ params }: PageProps<"/forms/[period]">) {
  return (
    <main className="print-root">
      <style>{PRINT_CSS}</style>
      <Suspense fallback={<p className="p-8 text-center"><T>Preparing form…</T></p>}>
        <FormPages params={params} />
      </Suspense>
    </main>
  );
}
