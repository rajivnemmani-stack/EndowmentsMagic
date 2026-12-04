"use client";
import Link from "next/link";

export function PrintToolbar({ period }: { period: string }) {
  return (
    <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center justify-between rounded-md bg-white px-4 py-2 text-sm shadow">
      <Link href={`/projections?period=${period}`} className="text-brand hover:underline">
        ← Back to projections
      </Link>
      <span className="text-neutral-600">Print at 100% scale (no “fit to page”) on A4.</span>
      <button
        onClick={() => window.print()}
        className="rounded bg-brand px-4 py-1.5 font-medium text-white hover:opacity-90"
      >
        Print / ముద్రించు
      </button>
    </div>
  );
}
