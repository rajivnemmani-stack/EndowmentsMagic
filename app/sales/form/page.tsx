import { Suspense } from "react";
import QRCode from "qrcode";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { encodeFormQr, paginate, PaperFormPage, PRINT_CSS } from "@/modules/capture/client";
import { currentActor } from "@/modules/identity";
import { addDays, isDay, T, todayIST } from "@/modules/platform/client";
import { getOrg } from "@/modules/platform";
import { listItems, listUnits } from "@/modules/catalog";
import { SalesFormToolbar } from "@/app/sales/form/toolbar";

const TITLE_LOCAL: Record<string, string> = { te: "రోజువారీ అమ్మకాలు" };
const SOLD_LOCAL: Record<string, string> = { te: "అమ్మినవి" };

function dayLabel(d: string, lang: string | null) {
  const dt = new Date(`${d}T00:00:00`);
  const o: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
  const en = dt.toLocaleDateString("en-IN", o);
  const local = lang ? dt.toLocaleDateString(`${lang}-IN`, o) : null;
  return local && local !== en ? `${local} · ${en}` : en;
}

/**
 * Printable daily-sales sheets. ?date=YYYY-MM-DD&days=N → one sheet per day (dates printed in the
 * QR code); ?blank=N → N undated sheets (the date is chosen when the photo is read).
 */
async function Sheets({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const me = await currentActor();
  if (!me) redirect("/login?next=/sales");
  if (!me.permissions.has("sales.view")) return <p className="p-8 text-center"><T>Your role does not allow printing sales sheets.</T></p>;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const blank = Math.min(31, Math.max(0, Number(one("blank") ?? 0) || 0));
  const start = one("date") && isDay(one("date")!) ? one("date")! : todayIST();
  const days = Math.min(31, Math.max(1, Number(one("days") ?? 1) || 1));
  const dates: string[] = blank ? Array.from({ length: blank }, () => "") : Array.from({ length: days }, (_, i) => addDays(start, i));

  const org = await getOrg(me.orgId);
  const [units, items] = await Promise.all([listUnits(org.id), listItems(org.id)]);
  const pages = paginate(items);
  const titleLocal = org.localLanguage ? TITLE_LOCAL[org.localLanguage] : undefined;
  const title = titleLocal ? `${titleLocal} · Daily Sales` : "Daily Sales";

  const sheets = await Promise.all(
    dates.map(async (d) => ({
      d,
      qrs: await Promise.all(
        pages.map((rows, p) =>
          QRCode.toString(encodeFormQr({ kind: "sales", sheetId: org.id, period: d, page: p + 1, pages: pages.length, itemIds: rows.map((r) => r.id) }), {
            type: "svg",
            margin: 0,
            errorCorrectionLevel: "M",
          }),
        ),
      ),
    })),
  );

  return (
    <>
      <SalesFormToolbar date={start} days={days} blank={blank} />
      {sheets.map(({ d, qrs }) =>
        pages.map((rows, p) => (
          <PaperFormPage
            key={`${d}-${p}`}
            org={org}
            units={units}
            rows={rows}
            qrSvg={qrs[p]}
            pageIndex={p}
            title={title}
            subtitle={d ? dayLabel(d, org.localLanguage) : <span>Date / తేదీ: ____ / ____ / ________</span>}
            reference={`Page ${p + 1}/${pages.length}`}
            qtyLabel={{ local: org.localLanguage ? SOLD_LOCAL[org.localLanguage] : undefined, en: "Quantity sold" }}
            dateLine={false}
          />
        )),
      )}
    </>
  );
}

export default function SalesFormPage({ searchParams }: PageProps<"/sales/form">) {
  return (
    <main className="print-root">
      <style>{PRINT_CSS}</style>
      <Suspense fallback={<p className="p-8 text-center"><T>Preparing sheets…</T></p>}>
        <Sheets searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
