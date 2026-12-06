"use client";
import { useCallback, useEffect, useState } from "react";
import { APPROVAL_EVENT } from "@/modules/platform/client";
import type { ApprovalSummaryDTO } from "../types";
import { APPROVALS_CHANGED } from "./events";

const EVERY_MS = 60_000;

/**
 * Live counts for the bell: polled every minute while the window is visible, and at once when a
 * change is sent for approval, a request is decided, or the window comes back into view.
 */
export function useApprovalSummary(enabled: boolean): ApprovalSummaryDTO | null {
  const [summary, setSummary] = useState<ApprovalSummaryDTO | null>(null);
  const load = useCallback(async (signal: AbortSignal) => {
    if (document.visibilityState !== "visible") return;
    const res = await fetch("/api/approvals/summary", { cache: "no-store", signal }).catch(() => null);
    const body = res?.ok ? await res.json().catch(() => null) : null;
    if (body && !signal.aborted) setSummary(body.summary);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    // nothing is set after the bell goes away
    const ctl = new AbortController();
    const refresh = () => void load(ctl.signal);
    refresh();
    const timer = setInterval(refresh, EVERY_MS);
    window.addEventListener(APPROVAL_EVENT, refresh);
    window.addEventListener(APPROVALS_CHANGED, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      ctl.abort();
      clearInterval(timer);
      window.removeEventListener(APPROVAL_EVENT, refresh);
      window.removeEventListener(APPROVALS_CHANGED, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, load]);
  return enabled ? summary : null;
}
