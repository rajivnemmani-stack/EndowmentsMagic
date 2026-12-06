"use client";
import { useEffect, useRef, useState } from "react";
import { formatDay, formatNumber, isDay, itemNames, scoped, todayIST, useI18n, useObjectUrl } from "@/modules/platform/client";
import { loadPhoto, ocrReason, photoToDataUrl, photoToJpeg, readPrintedForm, type LoadedPhoto } from "@/modules/capture/client";
import type { ItemDTO } from "@/modules/catalog/client";

/** Read rows waiting to be put into a day's sheet (survives the jump to another date). */
export type SalesImport = { rows: { itemId: number; qty: number; needsReview: boolean }[]; source: "form_ocr" | "ai_ocr" };
export const importKey = (date: string) => scoped(`tp.sales.import.${date}`);

type Read = { itemId: number; qty: number; needsReview: boolean };
type State =
  | { kind: "pick" }
  | { kind: "busy"; what: string }
  | { kind: "error"; msg: string; offerAi: boolean }
  | { kind: "read"; source: "form_ocr" | "ai_ocr"; rows: Read[]; issues: string[]; datePrinted: boolean; pages: number[] };

/**
 * "Read paper sheet": photo of a filled daily-sales sheet → quantities. The printed sheet has a
 * QR code (temple + sale date), so it is read right here in the browser, the same way as the
 * projection form. Any other paper goes to the AI reader. Sheets can arrive days late: the sale
 * date comes from the sheet (or is picked, for undated sheets), not from today.
 */
export function ReadSalesSheet({ date, entityId, products, onClose, onApply }: {
  /** the day open on screen (the default for undated sheets) */
  date: string;
  entityId: number;
  products: ItemDTO[];
  onClose: () => void;
  onApply: (date: string) => void;
}) {
  const { lang, locale, tr, unitLabel } = useI18n();
  const [st, setSt] = useState<State>({ kind: "pick" });
  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  const [preview, setPreview] = useObjectUrl();
  const [saleDate, setSaleDate] = useState(date);
  const [saving, setSaving] = useState(false);
  const [warn, setWarn] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const today = todayIST();
  const name = (id: number) => {
    const it = products.find((p) => p.id === id);
    return it ? itemNames(it, lang).primary : `#${id}`;
  };

  async function take(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setSt({ kind: "error", msg: tr("Please choose a photo (JPG or PNG)."), offerAi: false });
    setSt({ kind: "busy", what: tr("Reading the sheet…") });
    await new Promise((r) => setTimeout(r, 30)); // let the spinner paint
    try {
      const p = await loadPhoto(file);
      setPhoto(p);
      setPreview(await photoToJpeg(p, 0.7));
      const res = await readPrintedForm(p, products);
      if (!res.ok) {
        const noQr = res.error === "no_qr" || res.error === "bad_qr";
        return setSt({
          kind: "error",
          msg: noQr
            ? tr("This photo has no readable QR code — it is not our printed sheet, or the code is cut off or blurred. Retake the photo, or read it with AI.")
            : res.error === "wrong_items"
              ? tr("The products on this sheet have changed since it was printed. Print a fresh sheet, or read it with AI.")
              : tr("Couldn't find the four black corner squares. Photograph the whole page, flat and well lit."),
          offerAi: noQr || res.error === "wrong_items",
        });
      }
      if (res.info.kind !== "sales") return setSt({ kind: "error", msg: tr("This is a monthly projection form, not a daily sales sheet. Use it on the Projections screen."), offerAi: false });
      if (res.info.sheetId !== entityId) return setSt({ kind: "error", msg: tr("This sheet was printed for another temple / entity. Switch to that entity first (top-left name)."), offerAi: false });
      const printed = res.info.period;
      if (printed) setSaleDate(printed);
      setSt((prev) => {
        // a second page of the same sheet adds to what was read
        const before = prev.kind === "read" && prev.source === "form_ocr" ? prev : null;
        const merged = new Map((before?.rows ?? []).map((r) => [r.itemId, r]));
        for (const r of res.rows) merged.set(r.itemId, { itemId: r.itemId, qty: r.qty, needsReview: r.needsReview });
        return {
          kind: "read",
          source: "form_ocr",
          rows: [...merged.values()],
          issues: [...(before?.issues ?? []), ...res.issues.map((i) => tr("{name}: read “{read}” — please type it", { name: name(i.itemId), read: i.read || "?" }))],
          datePrinted: !!printed || !!before?.datePrinted,
          pages: [...new Set([...(before?.pages ?? []), res.info.page])],
        };
      });
    } catch (e) {
      setSt({ kind: "error", msg: e instanceof Error ? tr(e.message) : String(e), offerAi: false });
    }
  }

  async function readAi() {
    if (!photo) return;
    setSt({ kind: "busy", what: tr("Reading with AI… (about 10–30 seconds)") });
    try {
      const res = await fetch("/api/ocr", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ purpose: "sales", image: photoToDataUrl(photo) }),
      });
      const body = await res.json();
      if (!res.ok)
        return setSt({
          kind: "error",
          msg: body.error === "ai_not_configured" ? tr("The AI reader is not set up on this server (needs an API key). Type the quantities instead.") : tr("AI reading failed: {msg}", { msg: body.message ? tr(body.message) : res.status }),
          offerAi: false,
        });
      setSt({
        kind: "read",
        source: "ai_ocr",
        // AI readings are always checked by a person
        rows: (body.rows as Read[]).map((r) => ({ itemId: r.itemId, qty: r.qty, needsReview: true })),
        issues: (body.issues as { text: string; read: string; reason: string }[]).map((i) => `${i.text}: “${i.read}” (${ocrReason(i.reason, lang, tr)})`),
        datePrinted: false,
        pages: [],
      });
    } catch (e) {
      setSt({ kind: "error", msg: tr("AI reading failed: {msg}", { msg: e instanceof Error ? tr(e.message) : String(e) }), offerAi: false });
    }
  }

  async function apply() {
    if (st.kind !== "read") return;
    if (!isDay(saleDate) || saleDate > today) return setWarn(tr("Pick the date these sales happened (today or earlier)."));
    setSaving(true);
    setWarn(null);
    try {
      // keep the photo with that day (audit). Not critical: if offline, the numbers still go in.
      if (photo) {
        const up = await fetch(`/api/sales/${saleDate}/image`, { method: "POST", headers: { "content-type": "image/jpeg" }, body: await photoToJpeg(photo) }).catch(() => null);
        if (up && up.status === 409) {
          setSaving(false);
          return setWarn(tr("Sales for {date} are already closed. Open that day and press “Reopen” first if the sheet has corrections.", { date: saleDate }));
        }
      }
      const pending: SalesImport = { rows: st.rows, source: st.source };
      sessionStorage.setItem(importKey(saleDate), JSON.stringify(pending));
      onApply(saleDate);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) {
        e.preventDefault();
        void take(f);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const review = st.kind === "read" ? st.rows.filter((r) => r.needsReview).length : 0;
  return (
    <div role="dialog" aria-modal="true" aria-label={tr("Read paper sales sheet")} className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 print:hidden">
      <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
        <div className="flex items-center border-b border-neutral-200 px-5 py-3">
          <h2 className="text-lg font-semibold">{tr("Read a paper sales sheet")}</h2>
          <button type="button" onClick={onClose} className="ml-auto rounded px-2 text-2xl leading-none text-neutral-500 hover:bg-neutral-100" aria-label={tr("Close")}>×</button>
        </div>
        <div className="flex min-h-0 flex-1 gap-4 overflow-auto p-5">
          <div className="w-72 shrink-0">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void take(e.dataTransfer.files[0]);
              }}
              onClick={() => fileRef.current?.click()}
              className="flex aspect-[210/297] cursor-pointer items-center justify-center overflow-hidden rounded border-2 border-dashed border-neutral-300 bg-neutral-50 text-center text-sm text-neutral-600 hover:border-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview ? <img src={preview} alt={tr("Sheet photo")} className="h-full w-full object-contain" /> : (
                <span className="px-4">📷<br />{tr("Click to choose a photo,")}<br />{tr("drop it here, or paste it")}<br />{tr("(Ctrl+V) from WhatsApp")}</span>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" data-testid="sales-photo-input"
              onChange={(e) => {
                void take(e.target.files?.[0]);
                e.target.value = "";
              }} />
            {st.kind === "read" && st.source === "form_ocr" && (
              <button type="button" onClick={() => fileRef.current?.click()} className="mt-2 w-full rounded border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50">
                {tr("+ Read another page of this sheet")}
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1">
            {st.kind === "pick" && (
              <div className="space-y-2 text-sm text-neutral-700">
                <p>{tr("Use the printed")} <b>{tr("Daily Sales sheet")}</b> {tr("(button “Print sheets”). Staff write the quantity sold in each box; take a photo of the whole page.")}</p>
                <p>{tr("The sheet's QR code tells us the temple and the date, so a sheet that arrives days late goes to the right day automatically.")}</p>
                <p className="text-neutral-500">{tr("Any other handwritten list can be read with AI (needs internet) — always check the numbers.")}</p>
              </div>
            )}
            {st.kind === "busy" && <p className="animate-pulse text-sm text-neutral-700" role="status">{st.what}</p>}
            {st.kind === "error" && (
              <div role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">
                {st.msg}
                {st.offerAi && photo && (
                  <button type="button" onClick={() => void readAi()} className="mt-2 block rounded bg-white px-3 py-1.5 font-medium text-brand ring-1 ring-brand">{tr("Read with AI")}</button>
                )}
              </div>
            )}
            {st.kind === "read" && (
              <div>
                <div className="mb-3 flex flex-wrap items-end gap-3 rounded border border-neutral-200 bg-neutral-50 p-3">
                  <label className="text-sm">
                    <span className="mb-1 block font-medium">{tr("Sales date")}</span>
                    <input type="date" value={saleDate} max={today} onChange={(e) => setSaleDate(e.target.value)} className="rounded border border-neutral-300 px-2 py-1.5" data-testid="sales-ocr-date" />
                  </label>
                  <p className="text-xs text-neutral-600">
                    {st.datePrinted ? tr("Date taken from the sheet's QR code.") : tr("No date printed on this sheet — check the date written on it and set it here.")}
                  </p>
                </div>
                <p className="mb-2 text-sm">
                  {tr("Read")} <b>{st.rows.length}</b> {tr(st.rows.length === 1 ? "item" : "items")}{st.source === "ai_ocr" ? ` ${tr("with AI")}` : ""}
                  {st.pages.length > 0 && <> {tr("from page {pages}", { pages: st.pages.sort().join(", ") })}</>}.
                  {review > 0 && <span className="ml-1 text-amber-700">{tr("{n} to check (marked ⚠).", { n: review })}</span>}
                </p>
                <table className="w-full text-sm" data-testid="sales-ocr-rows">
                  <tbody>
                    {st.rows.map((r) => {
                      const it = products.find((p) => p.id === r.itemId);
                      return (
                        <tr key={r.itemId} className={r.needsReview ? "bg-amber-50" : ""}>
                          <td className="border-b border-neutral-100 px-2 py-1">{r.needsReview && "⚠ "}{name(r.itemId)}</td>
                          <td className="border-b border-neutral-100 px-2 py-1 text-right tabular-nums">{formatNumber(r.qty, 3)} <span className="text-neutral-500">{it ? unitLabel(it.unit) : undefined}</span></td>
                        </tr>
                      );
                    })}
                    {st.rows.length === 0 && <tr><td className="py-4 text-neutral-500">{tr("No quantities found on this page.")}</td></tr>}
                  </tbody>
                </table>
                {st.issues.length > 0 && (
                  <ul className="mt-3 list-disc pl-5 text-sm text-amber-800">{st.issues.map((i) => <li key={i}>{i}</li>)}</ul>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-neutral-200 px-5 py-3">
          {warn && <p role="alert" className="text-sm text-red-700">{warn}</p>}
          <button type="button" onClick={onClose} className="ml-auto rounded border border-neutral-300 px-4 py-2">{tr("Cancel")}</button>
          <button type="button" disabled={st.kind !== "read" || saving || st.rows.length === 0} onClick={() => void apply()} data-testid="sales-ocr-apply"
            className="rounded bg-brand px-4 py-2 font-semibold text-white disabled:opacity-40">
            {tr("Put into sales of {date}", { date: isDay(saleDate) ? formatDay(saleDate, locale) : "…" })}
          </button>
        </div>
      </div>
    </div>
  );
}
