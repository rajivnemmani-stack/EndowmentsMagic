import type { ReactNode } from "react";

/** The standard look of a text input / select / textarea on a form. */
export const inputClass = "w-full rounded border border-neutral-300 px-2 py-1.5 text-sm";

/** A form field with its label above it. */
export function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-neutral-600">{label}</span>
      {children}
    </label>
  );
}
