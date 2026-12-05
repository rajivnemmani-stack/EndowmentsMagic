"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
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
          ⚡ No internet connection. Keep working — changes are kept on this computer and sent automatically when it is back.
        </div>
      )}
      {s.pending > 0 && (
        <div className="bg-amber-100 px-4 py-1.5 text-amber-900" data-testid="outbox-pending">
          ⏳ {s.pending} action{s.pending > 1 ? "s" : ""} waiting to be sent…
          {s.online && (
            <button type="button" className="ml-3 underline" onClick={() => void flushOutbox()}>
              Send now
            </button>
          )}
        </div>
      )}
      {justSent > 0 && (
        <div className="bg-emerald-100 px-4 py-1.5 text-emerald-900">
          ✓ {justSent} saved action{justSent > 1 ? "s were" : " was"} sent after the connection came back.
        </div>
      )}
      {failed.length > 0 && (
        <div className="bg-red-100 px-4 py-1.5 text-red-900">
          {failed.map((f, i) => (
            <div key={i}>
              ✗ Not accepted: {f.label} — {f.message}
            </div>
          ))}
          <button type="button" className="underline" onClick={clearFailed}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
