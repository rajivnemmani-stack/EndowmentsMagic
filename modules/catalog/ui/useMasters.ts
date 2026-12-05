"use client";
import { useCallback, useEffect, useState } from "react";
import { type OrgDTO, send, useI18n } from "@/modules/platform/client";
import type { CategoryDTO, ItemDTO, StorageDTO, UnitDTO } from "../types";
import type { SupplierDTO } from "@/modules/parties/client";

export interface Masters {
  org: OrgDTO;
  items: ItemDTO[];
  units: UnitDTO[];
  categories: CategoryDTO[];
  storages: StorageDTO[];
  /** vendor master */
  suppliers: SupplierDTO[];
  /** items used in projections: can only be deactivated */
  inUse: number[];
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

/** Writes go through the reliable outbox (idempotent, retried after power/network loss). */
export function api<T>(url: string, method: string, body?: unknown, label = `${method} ${url}`): Promise<T> {
  return send<T>(url, method, body, label);
}
