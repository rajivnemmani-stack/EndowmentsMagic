"use client";
/**
 * Reliable writes for flaky power and internet.
 *
 *  send() gives each user action an Idempotency-Key and first writes it to an outbox in
 *  localStorage (survives a power cut). It retries with backoff; when the connection is back —
 *  or the computer restarts and the app is opened again — the outbox is replayed with the SAME
 *  key, so the server applies each action exactly once.
 *
 *  - 2xx       → done, removed from the outbox
 *  - 4xx       → a real "no" (validation, permission): removed, error shown to the user
 *  - network / 5xx → kept; retried automatically
 */

interface OutboxEntry {
  key: string;
  url: string;
  method: string;
  body: unknown;
  /** what the user did, for the "waiting to send" list */
  label: string;
  at: number;
  /** the entity it was done in: replayed there even if the user has since switched */
  entity?: string;
}

/** Active entity id, mirrored in localStorage so drafts and queued actions stay with their entity. */
export const ENTITY_KEY = "tp.entity";
const activeEntity = () => {
  try {
    return localStorage.getItem(ENTITY_KEY) ?? "";
  } catch {
    return "";
  }
};
/** prefix for anything stored per entity */
export const scoped = (k: string) => `e${activeEntity()}.${k}`;

export class QueuedOffline extends Error {
  constructor(public entry: OutboxEntry) {
    super("No connection — saved on this computer, it will be sent automatically");
  }
}

export class ApiRejected extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

const KEY = "tp.outbox";
const EVENT = "tp-outbox";
const failedKey = "tp.outbox.failed";

const newKey = () =>
  (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`).replace(/[^A-Za-z0-9]/g, "").slice(0, 40);

function read<T>(k: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "[]") as T[];
  } catch {
    return [];
  }
}
function write(k: string, v: unknown[]) {
  localStorage.setItem(k, JSON.stringify(v));
  window.dispatchEvent(new Event(EVENT));
}

export const outbox = () => read<OutboxEntry>(KEY);
export const failedActions = () => read<{ label: string; message: string; at: number }>(failedKey);
export const clearFailed = () => write(failedKey, []);
const remove = (key: string) => write(KEY, outbox().filter((e) => e.key !== key));

/** One attempt. Resolves the JSON body, throws ApiRejected (4xx) or a plain Error (network/5xx). */
async function attempt<T>(e: OutboxEntry): Promise<T> {
  const res = await fetch(e.url, {
    method: e.method,
    headers: { "content-type": "application/json", "idempotency-key": e.key, ...(e.entity ? { "x-tp-entity": e.entity } : {}) },
    body: e.body === undefined ? undefined : JSON.stringify(e.body),
    keepalive: true,
  });
  const json = await res.json().catch(() => ({}));
  if (res.ok) return json as T;
  if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)
    throw new ApiRejected(json.message ?? `HTTP ${res.status}`, res.status, json.error);
  throw new Error(json.message ?? `HTTP ${res.status}`);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Send a user action reliably. Resolves with the server's answer; throws ApiRejected for a real
 * refusal, or QueuedOffline if it couldn't get through yet (it stays queued and will be sent).
 */
export async function send<T>(url: string, method: string, body: unknown, label: string): Promise<T> {
  const entry: OutboxEntry = { key: newKey(), url, method, body, label, at: Date.now(), entity: activeEntity() || undefined };
  write(KEY, [...outbox(), entry]);
  for (let i = 0; i < 4; i++) {
    try {
      const r = await attempt<T>(entry);
      remove(entry.key);
      return r;
    } catch (e) {
      if (e instanceof ApiRejected) {
        remove(entry.key);
        throw e;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) break;
      await wait(800 * 2 ** i);
    }
  }
  throw new QueuedOffline(entry);
}

let flushing: Promise<number> | null = null;
/** Replay everything waiting. Returns how many went through. */
export function flushOutbox(): Promise<number> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    for (const e of outbox()) {
      try {
        await attempt(e);
        remove(e.key);
        sent++;
      } catch (err) {
        if (err instanceof ApiRejected) {
          remove(e.key);
          write(failedKey, [...failedActions(), { label: e.label, message: err.message, at: Date.now() }]);
        } else break; // still offline: keep order, try later
      }
    }
    return sent;
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

export function subscribeOutbox(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** Message for any error from send(). */
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
