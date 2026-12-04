"use client";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { CategoryDTO, ItemDTO, OrgDTO, UnitDTO } from "@/lib/types";

export interface Masters {
  org: OrgDTO;
  items: ItemDTO[];
  units: UnitDTO[];
  categories: CategoryDTO[];
}

/** Loads all master data once; screens patch it locally after each save. */
export function useMasters() {
  const { configure } = useI18n();
  const [data, setData] = useState<Masters | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/masters");
      const body = await res.json();
      if (!res.ok) throw new Error(body.message ?? res.statusText);
      setData(body as Masters);
      configure({ org: body.org, units: body.units });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [configure]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void reload();
  }, [reload]);

  return { data, setData, error, reload };
}

/** JSON request that throws the server's message on failure. */
export async function api<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.message ?? `HTTP ${res.status}`);
  return json as T;
}
