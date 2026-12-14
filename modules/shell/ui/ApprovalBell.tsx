"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApprovalSummary } from "@/modules/approvals/client";
import { useBusiness, useSession } from "@/modules/identity/client";
import { ApiRejected, APPROVALS_CHANGED, formatDateTime, sendNow, useI18n } from "@/modules/platform/client";
import { useDismiss } from "./useDismiss";

/**
 * The bell: for the Executive Officer, requests waiting for approval; for everyone, decisions on
 * their own requests they haven't seen. The red number is "needs your attention".
 */
export function ApprovalBell() {
  const { t, tr, locale } = useI18n();
  const { me, can } = useSession();
  // a shop has no approvals screen: its owner says OK on Home, and staff see the answer here
  const { ownerOks: shop } = useBusiness();
  const live = useApprovalSummary(!!me);
  const [open, setOpen] = useState(false);
  // while open, the list stays as it was when opened (answers marked seen don't vanish while read);
  // it refreshes once closed
  const [snap, setSnap] = useState<typeof live>(null);

  /** seen was sent for this opening */
  const sent = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    setSnap(null);
    sent.current = false;
  }, []);
  useDismiss(ref, open, close);
  // as the server decides: a shop's owner only when it has no approvals module
  const decider = can("approvals.decide") || (shop && can("users.manage"));
  // only shop staff mark answers seen by opening it: their list holds still while read; others see it live
  // (the list only: the counts stay live)
  // shop staff see their own (answers first), even if they decide in another business
  const staffBell = shop && !decider;
  const pick = (x: typeof live) => (staffBell ? x?.mine : x?.latest) ?? [];
  const list = pick(open && snap && staffBell ? snap : live);
  const s = live;
  // in a shop, staff read the owner's answers right here: opening the bell is seeing the ones it shows
  // (any more come up next time). Sent once the list is there, even if the bell opened before it loaded.
  useEffect(() => {
    // what is on screen: the list as opened (or as first loaded, if it opened before that)
    const view = snap ?? live;
    if (!open || !view || sent.current || !shop || decider) return;
    sent.current = true;
    const shown = (view.mine ?? []).filter((l) => l.status !== "pending" && l.status !== "applying").map((l) => l.id);
    if (!shown.length) return;
    void sendNow("/api/approvals/seen", "POST", { ids: shown })
      .then(() => {
        // keep showing what was read (the list holds still), and refresh the counts and badge now
        setSnap((cur) => cur ?? view);
        window.dispatchEvent(new Event(APPROVALS_CHANGED));
      })
      .catch((e) => {
        // couldn't reach the server: try again on the next refresh while it is open (not if it said no)
        if (!(e instanceof ApiRejected)) sent.current = false;
      });
  }, [open, live, snap, shop, decider]);
  if (!me) return null;
  const attention = (s?.toDecide ?? 0) + (s?.decided ?? 0);
  const toggle = () => {
    if (open) return close();
    setSnap(live);
    setOpen(true);
  };
  const where = (id: number) => (shop ? "/bills" : `/approvals?box=${decider ? "todo" : "mine"}&open=${id}`);
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={open} data-testid="ap-bell"
        aria-label={`${t("apBell")}${attention ? ` (${attention})` : ""}`} title={t("apBell")}
        className="relative rounded-full p-1.5 hover:bg-white/15">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {attention > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4 text-white" data-testid="ap-badge">
            {attention > 99 ? "99+" : attention}
          </span>
        )}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-50 w-96 overflow-hidden rounded-md border border-neutral-200 bg-white text-sm text-neutral-800 shadow-lg">
          {decider && (
            <div className="border-b border-neutral-100 px-3 py-2 font-semibold">
              {s?.toDecide ? (s.toDecide === 1 ? tr("1 request waiting for your approval") : tr("{n} requests waiting for your approval", { n: s.toDecide })) : tr("Nothing waiting for your approval")}
            </div>
          )}
          {!decider && (
            <div className="border-b border-neutral-100 px-3 py-2">
              <b>{t("apMine")}</b>: {tr("{n} waiting", { n: s?.waiting ?? 0 })}{s?.decided ? `, ${tr("{n} decided (new)", { n: s.decided })}` : ""}
            </div>
          )}
          {list.map((l) => {
            const body = (
              <>
                <span className="block truncate">{tr(l.title)}</span>
                <span className="block text-xs text-neutral-500">
                  #{l.id} · {l.requestedByName} · {formatDateTime(l.requestedAt, locale)}
                  {me.entities.length > 1 && <> · {tr(l.entityName)}</>}
                  {!decider && <> · {t(`st_${l.status}`)}</>}
                </span>
              </>
            );
            return shop && !decider ? (
              <div key={l.id} role="menuitem" className="border-b border-neutral-50 px-3 py-2" data-testid={`ap-item-${l.id}`}>{body}</div>
            ) : (
              <Link key={l.id} role="menuitem" href={where(l.id)} onClick={() => { close(); if (shop) window.dispatchEvent(new Event(APPROVALS_CHANGED)); }} className="block border-b border-neutral-50 px-3 py-2 hover:bg-orange-50" data-testid={`ap-item-${l.id}`}>
                {body}
              </Link>
            );
          })}
          {!shop && (
            <Link role="menuitem" href="/approvals" onClick={close} className="block bg-neutral-50 px-3 py-2 text-center font-semibold text-brand hover:bg-orange-50">
              {t("navApprovals")} →
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
