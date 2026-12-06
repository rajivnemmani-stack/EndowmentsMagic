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
  const load = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const res = await fetch("/api/approvals/summary", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setSummary((await res.json()).summary);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => void load();
    refresh();
    const timer = setInterval(refresh, EVERY_MS);
    window.addEventListener(APPROVAL_EVENT, refresh);
    window.addEventListener(APPROVALS_CHANGED, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener(APPROVAL_EVENT, refresh);
      window.removeEventListener(APPROVALS_CHANGED, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, load]);
  return enabled ? summary : null;
}
