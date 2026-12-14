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
 *  - 202 + pending → the change was sent for approval: removed, SentForApproval thrown (and announced)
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

/**
 * Not an error: the change was accepted as a request and waits for the final authority. Screens
 * treat it as "done for now" (close the form, reload); a toast tells the user what happened.
 */
export class SentForApproval extends Error {
  constructor(
    message: string,
    public requestId: number,
  ) {
    super(message);
  }
}
/** window event fired when a change was sent for approval (toast + bell refresh) */
export const APPROVAL_EVENT = "tp-approval";
/** window event: requests were decided / withdrawn / seen, or opened from the bell: lists and the bell reload */
export const APPROVALS_CHANGED = "tp-approvals-changed";

function pendingOf(json: unknown): SentForApproval | null {
  const j = json as { pending?: unknown; requestId?: unknown; message?: unknown } | null;
  if (!j || j.pending !== true || typeof j.requestId !== "number") return null;
  const e = new SentForApproval(typeof j.message === "string" ? j.message : "Sent for approval", j.requestId);
  window.dispatchEvent(new CustomEvent(APPROVAL_EVENT, { detail: e.message }));
  return e;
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
      const pending = pendingOf(r);
      if (pending) throw pending;
      return r;
    } catch (e) {
      if (e instanceof ApiRejected || e instanceof SentForApproval) {
        remove(entry.key);
        throw e;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) break;
      await wait(800 * 2 ** i);
    }
  }
  throw new QueuedOffline(entry);
}

/**
 * Send once, right now, and never keep it in the browser: for anything carrying a secret (a
 * password), which must not sit in storage or be replayed later. Throws ApiRejected for a refusal,
 * or a plain Error if it couldn't get through (the person just tries again).
 */
export async function sendNow<T>(url: string, method: string, body: unknown): Promise<T> {
  const entry: OutboxEntry = { key: newKey(), url, method, body, label: "", at: Date.now(), entity: activeEntity() || undefined };
  try {
    const r = await attempt<T>(entry);
    const pending = pendingOf(r);
    if (pending) throw pending;
    return r;
  } catch (e) {
    if (e instanceof ApiRejected || e instanceof SentForApproval) throw e;
    throw new Error("Couldn't reach the server. Check the connection and try again.");
  }
}

let flushing: Promise<number> | null = null;
/** Replay everything waiting. Returns how many went through. */
export function flushOutbox(): Promise<number> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    for (const e of outbox()) {
      try {
        pendingOf(await attempt(e));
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

/** True when send() "failed" only because the change now waits for approval (already announced). */
export const sentForApproval = (e: unknown): e is SentForApproval => e instanceof SentForApproval;
