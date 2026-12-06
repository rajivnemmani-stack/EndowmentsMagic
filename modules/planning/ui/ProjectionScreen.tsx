"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { emailText, errorText, formatQty, itemNames, send, sentForApproval, useI18n, whatsappText } from "@/modules/platform/client";
import { computeTotals, isPeriod, nextPeriod } from "../totals";
import type { ItemDTO } from "@/modules/catalog/client";
import type { LineDTO, SheetBundle, SheetDTO } from "../types";
import type { OcrRow } from "@/modules/capture/client";
import { RequirePermission, useSession } from "@/modules/identity/client";
import { ProjectionGrid } from "./ProjectionGrid";
import { SourcePanel } from "./SourcePanel";

type SaveState = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; at: Date } | { kind: "error" };
type Toast = { id: number; text: string; undo?: () => void };

const AUTOSAVE_MS = 700;
/** Unsaved edits are mirrored here synchronously, so a reload, crash or power cut loses nothing. */
const localKey = (sheetId: number) => `tp.draft.${sheetId}`;

function readLocalDraft(sheetId: number, items: ItemDTO[]): LineDTO[] | null {
  try {
    const raw = localStorage.getItem(localKey(sheetId));
    if (!raw) return null;
    const ids = new Set(items.map((i) => i.id));
    const lines = (JSON.parse(raw) as { lines: LineDTO[] }).lines.filter((l) => ids.has(l.itemId));
    return Array.isArray(lines) ? lines : null;
  } catch {
    return null;
  }
}

export function ProjectionScreen() {
  return (
    <RequirePermission permission="projections.view">
      <Projection />
    </RequirePermission>
  );
}

function Projection() {
  const { can } = useSession();
  const { t, tr, lang, locale, configure, unitLabel } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const qp = params.get("period");
  const period = qp && isPeriod(qp) ? qp : nextPeriod();

  const [bundle, setBundle] = useState<SheetBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lines, setLines] = useState<LineDTO[]>([]);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [toast, setToast] = useState<Toast | null>(null);
  const [focusItem, setFocusItem] = useState<{ itemId: number; nonce: number } | null>(null);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // autosave bookkeeping (refs so timers always see the latest values)
  const dirty = useRef(false);
  const linesRef = useRef(lines);
  const sheetRef = useRef<SheetDTO | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<boolean> | null>(null);
  const mounted = useRef(true);
  useLayoutEffect(() => {
    linesRef.current = lines;
    sheetRef.current = bundle?.sheet ?? null;
    const sheet = sheetRef.current;
    if (dirty.current && sheet?.status === "draft") {
      try {
        localStorage.setItem(localKey(sheet.id), JSON.stringify({ lines }));
      } catch {
        /* storage full / private mode: server autosave still runs */
      }
    }
  });

  /** Saves pending edits now. Resolves true when the server has everything. */
  const flush = useCallback((): Promise<boolean> => {
    const run = async (): Promise<boolean> => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (inflight.current) await inflight.current;
      const sheet = sheetRef.current;
      if (!dirty.current || !sheet || sheet.status !== "draft") return true;
      dirty.current = false;
      setSave({ kind: "saving" });
      const sent = linesRef.current;
      const p = (async () => {
        try {
          const res = await fetch(`/api/sheets/${sheet.id}/lines`, {
            method: "PUT",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ lines: linesRef.current }),
            keepalive: true, // lets the save finish even if the tab is closed/reloaded right after an edit
          });
          if (!res.ok) throw new Error(String(res.status));
          const body = (await res.json()) as { sheet: SheetDTO };
          setBundle((b) => (b && b.sheet.id === body.sheet.id ? { ...b, sheet: body.sheet } : b));
          if (!dirty.current) {
            setSave({ kind: "saved", at: new Date() });
            if (linesRef.current === sent) localStorage.removeItem(localKey(sheet.id));
          }
          return true;
        } catch {
          dirty.current = true;
          setSave({ kind: "error" });
          // retry while the screen is open (flaky network / power); after that the local draft copy keeps the edits
          if (mounted.current) timer.current = setTimeout(() => void run(), 3000);
          return false;
        } finally {
          inflight.current = null;
        }
      })();
      inflight.current = p;
      const ok = await p;
      if (ok && dirty.current) return run(); // edits arrived while saving
      return ok;
    };
    return run();
  }, []);

  const mutate = useCallback(
    (fn: (prev: LineDTO[]) => LineDTO[]) => {
      setLines((prev) => {
        const next = fn(prev);
        if (next !== prev) {
          dirty.current = true;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
        }
        return next;
      });
    },
    [flush],
  );

  // load the sheet for the selected month (flushing pending edits of the previous one first)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await flush();
      setLoadError(null);
      try {
        const res = await fetch(`/api/sheets?period=${period}`);
        if (!res.ok) throw new Error((await res.json()).message ?? res.statusText);
        const b = (await res.json()) as SheetBundle;
        if (cancelled) return;
        // unsaved edits from a previous visit (reload / crash / offline) win over the server copy
        const local = b.sheet.status === "draft" ? readLocalDraft(b.sheet.id, b.items) : null;
        if (!local) localStorage.removeItem(localKey(b.sheet.id));
        setBundle(b);
        configure({ org: b.org, units: b.units });
        if (local) {
          dirty.current = true;
          setLines(local);
          setSave({ kind: "saving" });
          timer.current = setTimeout(() => void flush(), 50);
        } else {
          dirty.current = false;
          setLines(b.lines);
          setSave({ kind: "saved", at: new Date(b.sheet.updatedAt) });
        }
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period, flush, configure]);

  // leaving the screen: stop timers, send what's pending once (keepalive)
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (dirty.current) void flush();
    };
  }, [flush]);

  // best-effort save on close (the local draft copy covers the case where it doesn't land)
  useEffect(() => {
    const h = () => {
      if (dirty.current) void flush();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [flush]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast((cur) => (cur?.id === toast.id ? null : cur)), 6000);
    return () => clearTimeout(id);
  }, [toast]);

  const itemsById = useMemo(() => new Map((bundle?.items ?? []).map((i) => [i.id, i])), [bundle?.items]);
  const totals = useMemo(() => computeTotals(lines, itemsById), [lines, itemsById]);
  const readOnly = bundle?.sheet.status !== "draft" || !can("projections.edit");
  const name = (it: ItemDTO | undefined) => (it ? itemNames(it, lang).primary : "");

  // ---- line operations ----
  const onAdd = (itemId: number, qty: number) => {
    if (lines.some((l) => l.itemId === itemId) || Number.isNaN(qty)) {
      setFocusItem({ itemId, nonce: Date.now() });
      setToast({ id: Date.now(), text: t("alreadyAdded", { item: name(itemsById.get(itemId)) }) });
      return false;
    }
    // newest manual entry on top
    mutate((prev) => [{ itemId, qty, source: "manual", confidence: null, needsReview: false }, ...prev]);
    return true;
  };
  const onUpdate = (itemId: number, qty: number) =>
    mutate((prev) => prev.map((l) => (l.itemId === itemId ? { ...l, qty, needsReview: false, prevQty: undefined } : l)));
  const onConfirm = (itemId: number) =>
    mutate((prev) => prev.map((l) => (l.itemId === itemId ? { ...l, needsReview: false, prevQty: undefined } : l)));
  const onDelete = (itemId: number) => {
    const idx = lines.findIndex((l) => l.itemId === itemId);
    const removed = lines[idx];
    if (!removed) return;
    mutate((prev) => prev.filter((l) => l.itemId !== itemId));
    setToast({
      id: Date.now(),
      text: t("deleted", { item: name(itemsById.get(itemId)) }),
      undo: () =>
        mutate((prev) => {
          if (prev.some((l) => l.itemId === itemId)) return prev;
          const next = [...prev];
          next.splice(Math.min(idx, next.length), 0, removed);
          return next;
        }),
    });
  };
  /** OCR rows: update items already listed, append new ones below in paper order. */
  const onImport = (rows: OcrRow[], source: "form_ocr" | "ai_ocr") =>
    mutate((prev) => {
      const incoming = new Map(rows.map((r) => [r.itemId, r]));
      const updated = prev.map((l) => {
        const r = incoming.get(l.itemId);
        if (!r) return l;
        incoming.delete(l.itemId);
        const changed = r.qty !== l.qty;
        // the photo never silently overwrites a different typed value: keep "was …" and ask for review
        const conflict = changed && l.source === "manual";
        return {
          ...l,
          qty: r.qty,
          source,
          confidence: r.confidence,
          needsReview: r.needsReview || conflict,
          prevQty: conflict ? l.qty : l.prevQty,
        };
      });
      const added = [...incoming.values()].map((r) => ({
        itemId: r.itemId,
        qty: r.qty,
        source,
        confidence: r.confidence,
        needsReview: r.needsReview,
      }));
      return [...updated, ...added];
    });

  async function submit() {
    if (!bundle) return;
    const monthName = new Date(`${period}-01T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });
    if (!window.confirm(t("confirmSubmit", { month: monthName }))) return;
    setSubmitting(true);
    try {
      if (!(await flush())) return;
      const res = await fetch(`/api/sheets/${bundle.sheet.id}/submit`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setToast({ id: Date.now(), text: tr(body.message ?? "Submit failed") });
        return;
      }
      setBundle((b) => (b ? { ...b, sheet: body.sheet } : b));
    } finally {
      setSubmitting(false);
    }
  }

  /** A submitted month needs a correction: back to draft once the Executive Officer approves. */
  async function requestReopen() {
    if (!bundle) return;
    const reason = window.prompt(tr("What needs correcting in this submitted month? (needed for approval)"));
    if (!reason?.trim()) return;
    try {
      const { sheet } = await send<{ sheet: SheetDTO }>(`/api/sheets/${bundle.sheet.id}/reopen`, "POST", { reason }, `Reopen projection ${period}`);
      setBundle((b) => (b ? { ...b, sheet } : b));
    } catch (e) {
      if (!sentForApproval(e)) setToast({ id: Date.now(), text: tr(errorText(e)) });
    }
  }

  /** Plain-text copy of the sheet for WhatsApp / email. */
  const shareText = () => {
    const monthName = new Date(`${period}-01T00:00:00`).toLocaleDateString(locale, { month: "long", year: "numeric" });
    const rows = lines.map((l, i) => {
      const it = itemsById.get(l.itemId);
      return `${i + 1}. ${name(it)} — ${formatQty(l.qty, !Number.isInteger(l.qty))} ${it ? unitLabel(it.unit) : ""}`;
    });
    const status = bundle?.sheet.status === "draft" ? tr("(draft)") : tr("(submitted)");
    return [`*${bundle?.org.name ?? ""}*`, `${tr("Projection for {month}", { month: monthName })} ${status}`, "", ...rows].join("\n");
  };

  if (loadError)
    return <div role="alert" className="p-8 text-red-700">{tr("Could not load")}: {tr(loadError)}</div>;
  if (!bundle) return <ScreenSkeleton />;

  const submitBlockReason = readOnly
    ? null
    : lines.length === 0
      ? t("emptyGrid")
      : totals.reviewCount > 0
        ? t("toReview", { n: totals.reviewCount })
        : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">

      {/* sheet bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-neutral-200 bg-white px-4 py-2">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-neutral-600">{t("month")}</span>
          <input
            type="month"
            value={period}
            onChange={(e) => e.target.value && router.replace(`/projections?period=${e.target.value}`)}
            className="rounded border border-neutral-300 px-2 py-1 text-sm"
            data-testid="month"
          />
        </label>
        <StatusChip sheet={bundle.sheet} />
        <SaveIndicator save={save} readOnly={readOnly} />
        <div className="ml-auto flex items-center gap-2">
          <Link href={`/forms/${period}`} target="_blank"
            className="rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50">
            🖨 {t("printForm")}
          </Link>
          {lines.length > 0 && (
            <>
              <button type="button" onClick={() => whatsappText(shareText())} data-testid="share-sheet"
                className="rounded bg-[#25D366] px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90">{tr("WhatsApp")}</button>
              <button type="button" onClick={() => emailText(tr("Prasadam projection — {period}", { period }), shareText())}
                className="rounded border border-neutral-300 px-3 py-1.5 text-sm text-neutral-700 hover:bg-neutral-50">{tr("Email")}</button>
            </>
          )}
          {!readOnly && can("projections.submit") && (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!!submitBlockReason || submitting}
              title={submitBlockReason ?? undefined}
              className="rounded bg-brand px-4 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? t("submitting") : t("submit")}
            </button>
          )}
        </div>
      </div>

      {readOnly && bundle.sheet.submittedAt && (
        <div className="flex items-center gap-3 border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">
          <span className="flex-1">{t("submittedOn", { date: new Date(bundle.sheet.submittedAt).toLocaleString(locale) })}</span>
          {can("projections.edit") && (
            <button type="button" onClick={() => void requestReopen()} data-testid="request-reopen"
              className="rounded border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold hover:bg-emerald-100">
              {tr("Request correction")}
            </button>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <SourcePanel
          key={bundle.sheet.id}
          sheet={bundle.sheet}
          items={bundle.items}
          readOnly={readOnly}
          collapsed={panelCollapsed}
          onToggle={() => setPanelCollapsed((v) => !v)}
          onImport={onImport}
          onImageChange={(hasImage) => setBundle((b) => (b ? { ...b, sheet: { ...b.sheet, hasImage } } : b))}
        />
        <main className="flex min-w-0 flex-1 flex-col bg-white">
          <ProjectionGrid
            items={bundle.items}
            itemsById={itemsById}
            lines={lines}
            readOnly={readOnly}
            onAdd={onAdd}
            onUpdate={onUpdate}
            onConfirm={onConfirm}
            onDelete={onDelete}
            focusItem={focusItem}
          />
        </main>
      </div>

      {/* footer totals */}
      <footer className="flex items-center gap-6 border-t border-neutral-200 bg-white px-4 py-2.5 text-sm" data-testid="footer">
        <span>
          <span className="text-neutral-500">{t("items")}: </span>
          <span className="tabular font-semibold" data-testid="item-count">{totals.count}</span>
        </span>
        <span className="flex items-center gap-1">
          <span className="text-neutral-500">{t("totals")}: </span>
          <span className="tabular font-semibold" data-testid="totals">
            {totals.byUnit.length === 0
              ? "—"
              : totals.byUnit.map((u) => `${formatQty(u.total, u.allowDecimal)} ${unitLabel(u.unit)}`).join(" · ")}
          </span>
        </span>
        {totals.reviewCount > 0 && (
          <span className="ml-auto rounded bg-amber-100 px-2 py-0.5 text-amber-800" data-testid="review-count">
            ⚠ {t("toReview", { n: totals.reviewCount })}
          </span>
        )}
      </footer>

      {toast && (
        <div role="status" className="fixed bottom-14 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-md bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg">
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" className="font-semibold text-amber-300 hover:underline"
              onClick={() => { toast.undo?.(); setToast(null); }}>
              {t("undo")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function StatusChip({ sheet }: { sheet: SheetDTO }) {
  const { t } = useI18n();
  const draft = sheet.status === "draft";
  return (
    <span data-testid="status" className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${draft ? "bg-neutral-100 text-neutral-700" : "bg-emerald-100 text-emerald-800"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${draft ? "bg-neutral-400" : "bg-emerald-600"}`} />
      {draft ? t("draft") : t("submitted")}
    </span>
  );
}

function SaveIndicator({ save, readOnly }: { save: SaveState; readOnly: boolean }) {
  const { t, locale } = useI18n();
  if (readOnly) return null;
  const text =
    save.kind === "saving"
      ? t("saving")
      : save.kind === "error"
        ? t("saveFailed")
        : save.kind === "saved"
          ? t("savedAt", { time: save.at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) })
          : "";
  return (
    <span data-testid="save-state" className={`text-xs ${save.kind === "error" ? "text-red-600" : "text-neutral-500"}`}>
      {text}
    </span>
  );
}

function ScreenSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-12 border-b border-neutral-200 bg-white" />
      <div className="flex-1 animate-pulse bg-neutral-50" />
    </div>
  );
}
