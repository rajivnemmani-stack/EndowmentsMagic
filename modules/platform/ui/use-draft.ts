"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { scoped } from "./net";

/**
 * useState that is mirrored to localStorage, so a half-filled form survives a power cut or a
 * closed tab. Call clear() after a successful save.
 */
export function useDraft<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void, () => void] {
  const storageKey = scoped(`tp.form.${key}`);
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? ({ ...initial, ...JSON.parse(raw) } as T) : initial;
    } catch {
      return initial;
    }
  });
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* storage full: form still works */
    }
  }, [storageKey, value]);
  const set = useCallback((v: T | ((p: T) => T)) => {
    touched.current = true;
    setValue(v);
  }, []);
  const clear = useCallback(() => {
    touched.current = false;
    localStorage.removeItem(storageKey);
  }, [storageKey]);
  return [value, set, clear];
}
