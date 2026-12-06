"use client";
import { useEffect, useRef, useState } from "react";
import { itemNames, useI18n, useObjectUrl } from "@/modules/platform/client";
import { type LoadedPhoto, loadPhoto, type OcrRow, ocrReason, photoToDataUrl, photoToJpeg, readPrintedForm } from "@/modules/capture/client";
import type { ItemDTO } from "@/modules/catalog/client";
import type { SheetDTO } from "../types";

interface Props {
  sheet: SheetDTO;
  items: ItemDTO[];
  readOnly: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onImport: (rows: OcrRow[], source: "form_ocr" | "ai_ocr") => void;
  onImageChange: (hasImage: boolean) => void;
}

type Status =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; n: number; r: number; issues: string[] }
  | { kind: "error"; msg: string; offerAi?: boolean };

/** Left panel: the photographed paper sheet, a zoom/pan viewer, and the read buttons.
 *  Mount with key={sheet.id} so switching months starts fresh. */
export function SourcePanel({ sheet, items, readOnly, collapsed, onToggle, onImport, onImageChange }: Props) {
  const { t, tr, lang } = useI18n();
  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  // the stored photo (server) until a new one is chosen here (blob:, released when replaced / closed)
  const [stored, setStored] = useState<string | null>(() =>
    sheet.hasImage ? `/api/sheets/${sheet.id}/image?v=${encodeURIComponent(sheet.updatedAt)}` : null,
  );
  const [local, setLocal] = useObjectUrl();
  const src = local ?? stored;
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function ensurePhoto(): Promise<LoadedPhoto | null> {
    if (photo) return photo;
    if (!src) return null;
    const blob = await (await fetch(src)).blob();
    const p = await loadPhoto(blob);
    setPhoto(p);
    return p;
  }

  async function takeFile(file: File | undefined) {
    if (!file || readOnly) return;
    if (!file.type.startsWith("image/")) {
      setStatus({ kind: "error", msg: tr("Images only (JPG / PNG)") });
      return;
    }
    setStatus({ kind: "busy" });
    try {
      const p = await loadPhoto(file);
      setPhoto(p);
      const jpeg = await photoToJpeg(p);
      setLocal(jpeg);
      // keep the original with the sheet (audit trail)
      const up = await fetch(`/api/sheets/${sheet.id}/image`, {
        method: "POST",
        headers: { "content-type": "image/jpeg" },
        body: jpeg,
      });
      if (up.ok) onImageChange(true);
      setStatus({ kind: "idle" });
      await readForm(p);
    } catch (e) {
      setStatus({ kind: "error", msg: e instanceof Error ? tr(e.message) : String(e) });
    }
  }

  // Paste a photo straight from WhatsApp (copy image → Ctrl+V anywhere on the screen)
  const takeFileRef = useRef(takeFile);
  useEffect(() => {
    takeFileRef.current = takeFile;
  });
  useEffect(() => {
    if (readOnly) return;
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      void takeFileRef.current(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [readOnly]);

  const nameOf = (id: number) => {
    const it = items.find((i) => i.id === id);
    return it ? itemNames(it, lang).primary : `#${id}`;
  };

  async function readForm(p?: LoadedPhoto) {
    const ph = p ?? (await ensurePhoto());
    if (!ph) return;
    setStatus({ kind: "busy" });
    // yield so the spinner paints before the CPU-bound work
    await new Promise((r) => setTimeout(r, 30));
    try {
      const res = await readPrintedForm(ph, items);
      if (!res.ok) {
        const msg = res.error === "no_qr" || res.error === "bad_qr" ? t("noQr") : t("markersNotFound");
        setStatus({ kind: "error", msg, offerAi: res.error === "no_qr" || res.error === "bad_qr" });
        return;
      }
      if (res.info.kind !== "projection" || res.info.sheetId !== sheet.id) {
        setStatus({ kind: "error", msg: t("wrongSheet", { period: res.info.period }) });
        return;
      }
      onImport(res.rows, "form_ocr");
      setStatus({
        kind: "done",
        n: res.rows.length,
        r: res.rows.filter((r) => r.needsReview).length,
        issues: res.issues.map((i) => `${nameOf(i.itemId)}: “${i.read}” (${ocrReason(i.reason, lang, tr)})`),
      });
    } catch (e) {
      setStatus({ kind: "error", msg: e instanceof Error ? tr(e.message) : String(e) });
    }
  }

  async function readAi() {
    const ph = await ensurePhoto();
    if (!ph) return;
    setStatus({ kind: "busy" });
    try {
      const res = await fetch("/api/ocr", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sheetId: sheet.id, image: photoToDataUrl(ph) }),
      });
      const body = await res.json();
      if (!res.ok) {
        setStatus({
          kind: "error",
          msg: body.error === "ai_not_configured" ? t("aiNotConfigured") : t("aiFailed", { msg: body.message ? tr(body.message) : res.status }),
        });
        return;
      }
      onImport(body.rows as OcrRow[], "ai_ocr");
      setStatus({
        kind: "done",
        n: body.rows.length,
        r: body.rows.length,
        issues: (body.issues as { text: string; read: string; reason: string }[]).map(
          (i) => `${i.text}: “${i.read}” (${ocrReason(i.reason, lang, tr)})`,
        ),
      });
    } catch (e) {
      setStatus({ kind: "error", msg: t("aiFailed", { msg: e instanceof Error ? tr(e.message) : String(e) }) });
    }
  }

  async function discard() {
    setPhoto(null);
    setLocal(null);
    setStored(null);
    setStatus({ kind: "idle" });
    await fetch(`/api/sheets/${sheet.id}/image`, { method: "DELETE" });
    onImageChange(false);
  }

  if (collapsed) {
    return (
      <aside className="flex w-10 shrink-0 flex-col items-center border-r border-neutral-200 bg-white py-3">
        <button type="button" onClick={onToggle} title={t("expand")} aria-label={t("expand")}
          className="rounded p-1.5 text-neutral-500 hover:bg-neutral-100">
          ⇥
        </button>
        <span className="mt-4 rotate-180 text-xs text-neutral-500 [writing-mode:vertical-rl]">{t("sourceSheet")}</span>
      </aside>
    );
  }

  const busy = status.kind === "busy";
  return (
    <aside className="flex w-[380px] shrink-0 flex-col border-r border-neutral-200 bg-white" data-testid="source-panel">
      <div className="flex items-center justify-between border-b border-neutral-200 px-3 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{t("sourceSheet")}</h2>
        <button type="button" onClick={onToggle} title={t("collapse")} aria-label={t("collapse")}
          className="rounded p-1 text-neutral-500 hover:bg-neutral-100">
          ⇤
        </button>
      </div>

      <div
        className={`relative m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border-2 border-dashed ${dragOver ? "border-brand bg-brand-soft" : "border-neutral-300"} ${src ? "border-solid border-neutral-200" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!readOnly) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void takeFile(e.dataTransfer.files[0]);
        }}
      >
        {src ? (
          <ZoomPan key={src} src={src} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-neutral-500">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
              <path d="M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5" strokeLinejoin="round" />
            </svg>
            <p>{t("dropPhoto")}</p>
            <p className="text-xs">{t("or")}</p>
            <button type="button" disabled={readOnly} onClick={() => fileRef.current?.click()}
              className="rounded border border-neutral-300 px-3 py-1.5 text-neutral-700 hover:bg-neutral-50 disabled:opacity-50">
              {t("browse")}
            </button>
            {!readOnly && <p className="text-xs text-neutral-400">{tr("Photo on WhatsApp? Right-click it → Copy image, then press Ctrl+V here.")}</p>}
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          data-testid="file-input"
          onChange={(e) => {
            void takeFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <div className="space-y-2 border-t border-neutral-200 p-3 text-sm">
        {status.kind === "busy" && <p className="text-neutral-600">{t("reading")}</p>}
        {status.kind === "error" && <p role="alert" className="text-red-700">{status.msg}</p>}
        {status.kind === "done" && (
          <div role="status" className="text-emerald-800">
            <p>{t("readResult", { n: status.n, r: status.r })}</p>
            {status.issues.length > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs text-amber-800">
                {status.issues.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {!readOnly && src && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void readForm()}
              className="rounded bg-brand px-3 py-1.5 font-medium text-white hover:opacity-90 disabled:opacity-50">
              {busy ? t("reading") : t("readSheet")}
            </button>
            <button type="button" disabled={busy} onClick={() => void readAi()}
              className={`rounded border px-3 py-1.5 hover:bg-neutral-50 disabled:opacity-50 ${status.kind === "error" && status.offerAi ? "border-brand text-brand" : "border-neutral-300 text-neutral-700"}`}>
              {t("readWithAi")}
            </button>
            <button type="button" disabled={busy} onClick={() => void discard()}
              className="ml-auto rounded px-2 py-1.5 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50">
              {t("discard")}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

function ZoomPan({ src }: { src: string }) {
  const { t } = useI18n();
  const [z, setZ] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  return (
    <div className="relative flex-1 overflow-hidden bg-neutral-100"
      onWheel={(e) => setZ((v) => Math.min(6, Math.max(1, v * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX - off.x, y: e.clientY - off.y };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => drag.current && setOff({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y })}
      onPointerUp={() => (drag.current = null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={t("sourceSheet")} draggable={false} data-testid="sheet-photo"
        className="absolute inset-0 h-full w-full cursor-grab select-none object-contain active:cursor-grabbing"
        style={{ transform: `translate(${off.x}px, ${off.y}px) scale(${z})` }} />
      <div className="absolute bottom-2 right-2 flex gap-1 rounded bg-white/90 p-1 shadow">
        <button type="button" className="h-7 w-7 rounded hover:bg-neutral-100" title={t("zoomOut")} onClick={() => setZ((v) => Math.max(1, v / 1.3))}>−</button>
        <button type="button" className="h-7 rounded px-2 text-xs hover:bg-neutral-100" title={t("fit")} onClick={() => { setZ(1); setOff({ x: 0, y: 0 }); }}>{t("fit")}</button>
        <button type="button" className="h-7 w-7 rounded hover:bg-neutral-100" title={t("zoomIn")} onClick={() => setZ((v) => Math.min(6, v * 1.3))}>+</button>
      </div>
    </div>
  );
}
