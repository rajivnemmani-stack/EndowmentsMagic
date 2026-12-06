"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "./net";

interface State<T> {
  /** url of the last answer (data or error) */
  url: string | null;
  /** url the data came from */
  dataUrl: string | null;
  data: T | null;
  error: string | null;
}

interface JsonResource<T> {
  data: T | null;
  /** the server's message (or a network problem) from the last request; cleared by a good answer */
  error: string | null;
  /** true until the first answer for the current url */
  loading: boolean;
  /** fetch again (resolves when the answer is in) */
  reload: () => Promise<void>;
  /** patch the loaded data locally after a save */
  setData: (next: T | null | ((prev: T | null) => T | null)) => void;
}

/**
 * GET JSON for a screen. A newer request (url change or reload) aborts the older one, so a slow old
 * answer never overwrites a newer one, and nothing is set after the screen closes. `url` null =
 * don't fetch. While a new url loads the previous data stays, unless `reset` is set.
 */
export function useJson<T>(url: string | null, { reset = false }: { reset?: boolean } = {}): JsonResource<T> {
  const [state, setState] = useState<State<T>>({ url: null, dataUrl: null, data: null, error: null });
  const ctl = useRef<AbortController | null>(null);
  const alive = useRef(true);

  // declared first so it runs before the fetch effect (also on React's dev re-mount)
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ctl.current?.abort();
    };
  }, []);

  const load = useCallback(async (u: string) => {
    ctl.current?.abort();
    if (!alive.current) return;
    const c = new AbortController();
    ctl.current = c;
    try {
      const res = await fetch(u, { cache: "no-store", signal: c.signal });
      if (res.ok) {
        const data = (await res.json()) as T;
        if (!c.signal.aborted) setState({ url: u, dataUrl: u, data, error: null });
        return;
      }
      const body = await res.json().catch(() => ({}));
      if (!c.signal.aborted) setState((s) => ({ ...s, url: u, error: body?.message ?? "Could not load" }));
    } catch (e) {
      if (c.signal.aborted) return;
      setState((s) => ({ ...s, url: u, error: navigator.onLine ? errorText(e) : "No internet connection — connect and try again." }));
    }
  }, []);

  useEffect(() => {
    if (url === null) return;
    void load(url);
    return () => ctl.current?.abort();
  }, [url, load]);

  const reload = useCallback(() => (url === null ? Promise.resolve() : load(url)), [url, load]);
  const setData = useCallback<JsonResource<T>["setData"]>(
    (next) => setState((s) => ({ ...s, data: typeof next === "function" ? (next as (p: T | null) => T | null)(s.data) : next })),
    [],
  );

  return {
    data: reset && state.dataUrl !== url ? null : state.data,
    error: state.error,
    loading: url !== null && state.url !== url,
    reload,
    setData,
  };
}
