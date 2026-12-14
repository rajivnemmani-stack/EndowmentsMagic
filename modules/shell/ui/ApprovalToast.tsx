"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useBusiness } from "@/modules/identity/client";
import { APPROVAL_EVENT, useI18n } from "@/modules/platform/client";

const SHOW_MS = 7000;

/** "Sent for approval" — shown whenever a change is accepted as a request instead of done. */
export function ApprovalToast() {
  const { tr } = useI18n();
  // a shop has no approvals screen: the owner sees it on their Home
  const { ownerOks: shop } = useBusiness();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSent = (e: Event) => {
      setText((e as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setText(null), SHOW_MS);
    };
    window.addEventListener(APPROVAL_EVENT, onSent);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(APPROVAL_EVENT, onSent);
    };
  }, []);
  if (!text) return null;
  return (
    <div role="status" data-testid="ap-toast"
      className="fixed bottom-6 left-1/2 z-[60] flex max-w-xl -translate-x-1/2 items-start gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 shadow-lg print:hidden">
      <span aria-hidden className="text-lg leading-5">📨</span>
      <span className="flex-1">
        {tr(text)}
        {!shop && <>{" "}<Link href="/approvals?box=mine" className="font-semibold underline">{tr("Track it")}</Link></>}
      </span>
      <button type="button" onClick={() => setText(null)} aria-label={tr("Close")} className="text-sky-700 hover:text-sky-900">✕</button>
    </div>
  );
}
