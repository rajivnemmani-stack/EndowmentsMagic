"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/modules/identity/client";
import { errorText, fillNodes, formatDateTime, msg, type MsgKey, send, useI18n } from "@/modules/platform/client";
import type { ApprovalDTO, ApprovalStatus, SnapshotRows } from "../types";
import { APPROVALS_CHANGED } from "./events";

type Box = "todo" | "mine" | "all";

const STATUS_STYLE: Record<ApprovalStatus, string> = {
  pending: "bg-amber-100 text-amber-900",
  applying: "bg-sky-100 text-sky-900",
  approved: "bg-emerald-100 text-emerald-900",
  rejected: "bg-red-100 text-red-800",
  withdrawn: "bg-neutral-200 text-neutral-700",
  failed: "bg-red-100 text-red-800",
};
const STATUS_ICON: Record<ApprovalStatus, string> = { pending: "⏳", applying: "⚙", approved: "✓", rejected: "✕", withdrawn: "↩", failed: "⚠" };
const STEP_TEXT = { submitted: msg("Requested"), approved: msg("Approved"), rejected: msg("Rejected"), withdrawn: msg("Withdrawn"), failed: msg("Could not apply") } as const;

const when = (iso: string | null, locale: string) => (iso ? formatDateTime(iso, locale) : "");
const show = (v: SnapshotRows[number][1] | undefined) => (v === null || v === undefined || v === "" ? "—" : String(v));

/**
 * Change requests. The Executive Officer sees "Waiting for me" first: each request shows what
 * changes (now → proposed), why, who asked, and the flow so far; Approve applies it, Reject needs
 * a note. Makers follow their own requests; auditors see everything.
 */
export function ApprovalsScreen() {
  const { t, tr } = useI18n();
  const { can, me } = useSession();
  const sp = useSearchParams();
  const decider = can("approvals.decide");
  const auditor = decider || can("approvals.view");
  const [chosen, setBox] = useState<Box | null>(() => sp.get("box") as Box | null);
  // the default tab depends on the role, so wait for the session before loading anything
  const box: Box | null = me ? (chosen ?? (decider ? "todo" : "mine")) : null;
  const [status, setStatus] = useState<ApprovalStatus | "">("");
  const [rows, setRows] = useState<ApprovalDTO[] | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(() => Number(sp.get("open")) || null);

  useEffect(() => {
    if (!box) return;
    // a newer tab / filter wins; nothing is set after the screen closes
    let live = true;
    const q = new URLSearchParams({ box, ...(status ? { status } : {}) });
    void (async () => {
      const res = await fetch(`/api/approvals?${q}`, { cache: "no-store" }).catch(() => null);
      const body = await res?.json().catch(() => ({}));
      if (!live) return;
      if (!res?.ok) {
        setErr(body?.message ?? msg("Could not load the requests"));
        return;
      }
      setErr("");
      setRows(body.requests);
      if (box === "mine") {
        // with no filter, opening Mine is seeing them all; with one, only the answers it shows
        const ids = (body.requests as { id: number; status: string }[]).filter((r) => r.status !== "pending" && r.status !== "applying").map((r) => r.id);
        if (!status) await fetch("/api/approvals/seen", { method: "POST" }).catch(() => null);
        else for (let i = 0; i < ids.length && live; i += 100) await fetch("/api/approvals/seen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ids.slice(i, i + 100) }) }).catch(() => null);
        if (live) window.dispatchEvent(new Event(APPROVALS_CHANGED));
      }
    })();
    return () => {
      live = false;
    };
  }, [box, status]);

  const tabs: { key: Box; label: MsgKey; show: boolean }[] = [
    { key: "todo", label: "apWaiting", show: decider },
    { key: "mine", label: "apMine", show: true },
    { key: "all", label: "apAll", show: auditor },
  ];
  // which tabs show depends on the role: nothing until the session is known (this also keeps the
  // server HTML free of text, so the chosen language never has to replace it during hydration)
  if (!box) return <main className="mx-auto w-full max-w-5xl flex-1 p-6"><div className="h-40 animate-pulse rounded-lg bg-neutral-100" /></main>;

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" className="flex gap-1 rounded-lg bg-neutral-200/70 p-1 text-sm">
          {tabs.filter((x) => x.show).map((x) => (
            <button key={x.key} role="tab" type="button" aria-selected={box === x.key} data-testid={`ap-tab-${x.key}`}
              onClick={() => { setRows(null); setBox(x.key); }}
              className={`rounded-md px-3 py-1.5 ${box === x.key ? "bg-white font-semibold shadow-sm" : "text-neutral-600 hover:text-neutral-900"}`}>
              {t(x.label)}
              {x.key === "todo" && box === "todo" && rows ? ` (${rows.length})` : ""}
            </button>
          ))}
        </div>
        {box !== "todo" && (
          <select value={status} onChange={(e) => setStatus(e.target.value as ApprovalStatus | "")} aria-label={tr("Status")}
            className="ml-auto rounded-md border border-neutral-300 bg-white px-2 py-1.5 text-sm">
            <option value="">{tr("All statuses")}</option>
            {(["pending", "approved", "rejected", "failed", "withdrawn"] as const).map((s) => (
              <option key={s} value={s}>{t(`st_${s}`)}</option>
            ))}
          </select>
        )}
      </div>

      {decider && box === "todo" && (
        <p className="text-sm text-neutral-600">
          {tr("You are the final authority. Approving applies the change at once; rejecting leaves everything as it is and tells the person why.")}
        </p>
      )}
      {!decider && box === "mine" && (
        <p className="text-sm text-neutral-600">
          {tr("Changes to master data and to submitted records wait here until the Executive Officer approves them.")}
        </p>
      )}
      {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{tr(err)}</p>}
      {!rows && !err && <div className="h-40 animate-pulse rounded-lg bg-neutral-100" />}
      {rows?.length === 0 && <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-neutral-500" data-testid="ap-empty">{t("apNone")}</p>}

      <ul className="space-y-3" data-testid="ap-list">
        {rows?.map((r) => (
          <RequestCard key={r.id} r={r} expanded={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)}
            canDecide={decider && r.status === "pending" && r.requestedBy !== me?.id}
            canWithdraw={r.status === "pending" && r.requestedBy === me?.id}
            showEntity={(me?.entities.length ?? 0) > 1}
            onChanged={(next) => {
              setRows((list) => (box === "todo" ? list!.filter((x) => x.id !== next.id) : list!.map((x) => (x.id === next.id ? next : x))));
              window.dispatchEvent(new Event(APPROVALS_CHANGED));
            }} />
        ))}
      </ul>
    </main>
  );
}

function StatusChip({ status }: { status: ApprovalStatus }) {
  const { t } = useI18n();
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`} data-testid="ap-status">
      <span aria-hidden>{STATUS_ICON[status]}</span>
      {t(`st_${status}`)}
    </span>
  );
}

function RequestCard({ r, expanded, onToggle, canDecide, canWithdraw, showEntity, onChanged }: {
  r: ApprovalDTO;
  expanded: boolean;
  onToggle: () => void;
  canDecide: boolean;
  canWithdraw: boolean;
  showEntity: boolean;
  onChanged: (r: ApprovalDTO) => void;
}) {
  const { t, tr, locale } = useI18n();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function act(url: string, body: unknown, label: string) {
    setBusy(true);
    setErr("");
    try {
      const { request } = await send<{ request: ApprovalDTO }>(url, "POST", body, label);
      onChanged(request);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const approve = () => act(`/api/approvals/${r.id}/decide`, { approve: true, note: note.trim() || null }, `Approve request #${r.id}`);
  const reject = () => {
    if (note.trim().length < 3) return setErr(msg("Write a short note saying why it is rejected"));
    void act(`/api/approvals/${r.id}/decide`, { approve: false, note: note.trim() }, `Reject request #${r.id}`);
  };

  return (
    <li className={`overflow-hidden rounded-lg border bg-white ${r.status === "pending" ? "border-amber-300" : "border-neutral-200"}`} data-testid="ap-request">
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-neutral-50">
        <span className="mt-0.5 font-mono text-xs text-neutral-400">#{r.id}</span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-neutral-900">{tr(r.title)}</span>
          <span className="block text-xs text-neutral-500">
            {r.requestedByName} · {when(r.requestedAt, locale)}
            {showEntity && <> · {tr(r.entityName)}</>}
            {r.decidedByName && r.status !== "pending" && <> · {tr("{status} by {name}", { status: t(`st_${r.status}`), name: r.decidedByName })}</>}
          </span>
          {r.reason && <span className="mt-1 block text-sm text-neutral-700">“{r.reason}”</span>}
        </span>
        <StatusChip status={r.status} />
        <span aria-hidden className="text-neutral-400">{expanded ? "▴" : "▾"}</span>
      </button>

      {expanded && (
        <div className="space-y-4 border-t border-neutral-100 px-4 py-4 text-sm">
          <ChangeTable before={r.before} after={r.after} />
          {r.error && <p className="rounded bg-red-50 px-3 py-2 text-red-700">⚠ {tr(r.error)}</p>}
          <Flow r={r} />
          {r.earlier.length > 0 && (
            <section>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-500">{t("apEarlier")}</h4>
              <ul className="divide-y divide-neutral-100 rounded border border-neutral-200">
                {r.earlier.map((e) => (
                  <li key={e.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="font-mono text-xs text-neutral-400">#{e.id}</span>
                    <span className="min-w-0 flex-1 truncate">{tr(e.title)}</span>
                    <span className="text-xs text-neutral-500">
                      {e.requestedByName}, {when(e.requestedAt, locale)}
                      {e.decidedByName && <> → {e.decidedByName}, {when(e.decidedAt, locale)}</>}
                      {e.decisionNote && <> — “{e.decisionNote}”</>}
                    </span>
                    <StatusChip status={e.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(canDecide || canWithdraw) && (
            <div className="space-y-2 rounded-md bg-neutral-50 p-3">
              {canDecide && (
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} data-testid="ap-note"
                  placeholder={tr("Note (needed when rejecting)")} className="w-full rounded-md border border-neutral-300 px-3 py-2" />
              )}
              {err && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-red-700">{tr(err)}</p>}
              <div className="flex flex-wrap gap-2">
                {canDecide && (
                  <>
                    <button type="button" disabled={busy} onClick={() => void approve()} data-testid="ap-approve"
                      className="rounded-md bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                      ✓ {t("apApprove")}
                    </button>
                    <button type="button" disabled={busy} onClick={reject} data-testid="ap-reject"
                      className="rounded-md border border-red-300 bg-white px-4 py-2 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
                      ✕ {t("apReject")}
                    </button>
                  </>
                )}
                {canWithdraw && (
                  <button type="button" disabled={busy} onClick={() => void act(`/api/approvals/${r.id}/withdraw`, {}, `Withdraw request #${r.id}`)} data-testid="ap-withdraw"
                    className="rounded-md border border-neutral-300 bg-white px-4 py-2 hover:bg-neutral-100 disabled:opacity-50">
                    ↩ {t("apWithdraw")}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Field by field: what it is now, what it will be. Changed fields are highlighted. */
function ChangeTable({ before: b, after: a }: { before: SnapshotRows | null; after: SnapshotRows | null }) {
  const { t, tr } = useI18n();
  const value = (v: SnapshotRows[number][1] | undefined) => tr(show(v));
  const before = b && new Map(b);
  const after = a && new Map(a);
  const fields = [...new Set([...(b ?? []), ...(a ?? [])].map(([k]) => k))];
  if (!fields.length) return null;
  return (
    <table className="w-full table-fixed border-collapse overflow-hidden rounded border border-neutral-200" data-testid="ap-changes">
      <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
        <tr>
          <th className="w-1/4 px-3 py-1.5 font-semibold" />
          <th className="px-3 py-1.5 font-semibold">{before ? t("apNow") : ""}</th>
          <th className="px-3 py-1.5 font-semibold">{after ? t("apProposed") : tr("Removed")}</th>
        </tr>
      </thead>
      <tbody>
        {fields.map((f) => {
          const changed = before && after ? show(before.get(f)) !== show(after.get(f)) : true;
          return (
            <tr key={f} className={`border-t border-neutral-100 ${changed ? "bg-amber-50" : ""}`}>
              <td className="px-3 py-1.5 text-neutral-500">{tr(f)}</td>
              <td className={`break-words px-3 py-1.5 ${changed && after ? "text-neutral-500 line-through decoration-neutral-400" : ""}`}>{before ? value(before.get(f)) : ""}</td>
              <td className={`break-words px-3 py-1.5 ${changed ? "font-semibold text-neutral-900" : ""}`}>{after ? value(after.get(f)) : ""}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The approval flow: requested → (waiting for the Executive Officer) → approved / rejected. */
function Flow({ r }: { r: ApprovalDTO }) {
  const { t, tr, locale } = useI18n();
  const dot = { submitted: "bg-sky-500", approved: "bg-emerald-600", rejected: "bg-red-600", withdrawn: "bg-neutral-400", failed: "bg-red-600" } as const;
  return (
    <section>
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">{t("apFlow")}</h4>
      <ol className="relative space-y-3 border-l-2 border-neutral-200 pl-5" data-testid="ap-flow">
        {r.events.map((e, i) => (
          <li key={i} className="relative">
            <span className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-2 ring-white ${dot[e.step]}`} />
            <div>
              {fillNodes(tr("{step} by {name}"), { step: <b>{tr(STEP_TEXT[e.step])}</b>, name: e.byName })} <span className="text-neutral-500">({tr(e.byRole)})</span>
              <span className="text-xs text-neutral-500"> · {when(e.at, locale)}</span>
            </div>
            {e.note && <div className="text-neutral-700">“{tr(e.note)}”</div>}
          </li>
        ))}
        {(r.status === "pending" || r.status === "applying") && (
          <li className="relative text-amber-800">
            <span className="absolute -left-[27px] top-1 h-3 w-3 animate-pulse rounded-full bg-amber-400 ring-2 ring-white" />
            {tr("Waiting for the Executive Officer (final approval)")}
          </li>
        )}
      </ol>
    </section>
  );
}
