"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "./i18n";
import { clearFailed, failedActions, flushOutbox, outbox, subscribeOutbox } from "./net";

// stable snapshots for useSyncExternalStore (re-read only when the outbox changes)
let snap = { online: true, pending: 0, failed: "[]" };
function read() {
  const next = { online: navigator.onLine, pending: outbox().length, failed: JSON.stringify(failedActions()) };
  if (next.online !== snap.online || next.pending !== snap.pending || next.failed !== snap.failed) snap = next;
  return snap;
}
const server = { online: true, pending: 0, failed: "[]" };

/**
 * App-wide strip at the bottom: offline notice, actions waiting to be sent (they replay on their
 * own), and anything the server refused on replay.
 */
export function NetworkStatus() {
  const s = useSyncExternalStore(subscribeOutbox, read, () => server);
  const { tr } = useI18n();
  const [justSent, setJustSent] = useState(0);
  const failed = JSON.parse(s.failed) as { label: string; message: string }[];

  // replay on open (e.g. after a power cut), when the connection returns, and every 20 s
  useEffect(() => {
    const go = () =>
      void flushOutbox().then((n) => {
        if (n) setJustSent(n);
      });
    go();
    window.addEventListener("online", go);
    const id = setInterval(go, 20_000);
    return () => {
      window.removeEventListener("online", go);
      clearInterval(id);
    };
  }, []);
  useEffect(() => {
    if (!justSent) return;
    const id = setTimeout(() => setJustSent(0), 5000);
    return () => clearTimeout(id);
  }, [justSent]);

  if (s.online && !s.pending && !failed.length && !justSent) return null;
  return (
    <div className="fixed bottom-0 left-0 right-0 z-[60] space-y-px text-sm print:hidden" data-testid="network-status">
      {!s.online && (
        <div className="bg-neutral-800 px-4 py-1.5 text-white">
          ⚡ {tr("No internet connection. Keep working — changes are kept on this computer and sent automatically when it is back.")}
        </div>
      )}
      {s.pending > 0 && (
        <div className="bg-amber-100 px-4 py-1.5 text-amber-900" data-testid="outbox-pending">
          ⏳ {tr(s.pending > 1 ? "{n} actions waiting to be sent…" : "{n} action waiting to be sent…", { n: s.pending })}
          {s.online && (
            <button type="button" className="ml-3 underline" onClick={() => void flushOutbox()}>
              {tr("Send now")}
            </button>
          )}
        </div>
      )}
      {justSent > 0 && (
        <div className="bg-emerald-100 px-4 py-1.5 text-emerald-900">
          ✓ {tr(justSent > 1 ? "{n} saved actions were sent after the connection came back." : "{n} saved action was sent after the connection came back.", { n: justSent })}
        </div>
      )}
      {failed.length > 0 && (
        <div className="bg-red-100 px-4 py-1.5 text-red-900">
          {failed.map((f, i) => (
            <div key={i}>
              ✗ {tr("Not accepted: {label} — {message}", { label: tr(f.label), message: tr(f.message) })}
            </div>
          ))}
          <button type="button" className="underline" onClick={clearFailed}>
            {tr("Dismiss")}
          </button>
        </div>
      )}
    </div>
  );
}
