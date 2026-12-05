"use client";

export function VoucherPrintButton() {
  return (
    <div className="mb-4 flex justify-end print:hidden">
      <button type="button" onClick={() => window.print()} className="rounded bg-brand px-4 py-1.5 font-medium text-white">🖨 Print</button>
    </div>
  );
}
