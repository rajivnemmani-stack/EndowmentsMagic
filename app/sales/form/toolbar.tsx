"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "@/modules/platform/client";

/** Choose what to print: sheets for given dates, or undated sheets to fill in any day. */
export function SalesFormToolbar({ date, days, blank }: { date: string; days: number; blank: number }) {
  const router = useRouter();
  const { tr } = useI18n();
  const [mode, setMode] = useState<"dated" | "blank">(blank ? "blank" : "dated");
  const [d, setD] = useState(date);
  const [n, setN] = useState(String(blank || days));
  const apply = () => router.replace(mode === "blank" ? `/sales/form?blank=${n}` : `/sales/form?date=${d}&days=${n}`);
  return (
    <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center gap-3 rounded-md bg-white px-4 py-2 text-sm shadow">
      <Link href={`/sales?date=${date}`} className="text-brand hover:underline">{tr("← Back to daily sales")}</Link>
      <select value={mode} onChange={(e) => setMode(e.target.value as "dated" | "blank")} className="rounded border border-neutral-300 px-2 py-1" aria-label={tr("Kind of sheet")}>
        <option value="dated">{tr("Sheets for dates")}</option>
        <option value="blank">{tr("Undated sheets")}</option>
      </select>
      {mode === "dated" && (
        <label className="flex items-center gap-1">{tr("From")} <input type="date" value={d} onChange={(e) => setD(e.target.value)} className="rounded border border-neutral-300 px-2 py-1" /></label>
      )}
      <label className="flex items-center gap-1">
        {mode === "dated" ? tr("Days") : tr("Copies")}
        <input value={n} onChange={(e) => setN(e.target.value)} inputMode="numeric" className="w-14 rounded border border-neutral-300 px-2 py-1 text-right" />
      </label>
      <button type="button" onClick={apply} className="rounded border border-neutral-300 px-3 py-1 hover:bg-neutral-50">{tr("Show")}</button>
      <button type="button" onClick={() => window.print()} className="ml-auto rounded bg-brand px-4 py-1.5 font-medium text-white hover:opacity-90">Print / ముద్రించు</button>
    </div>
  );
}
