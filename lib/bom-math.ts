import type { BomLineDTO } from "./types";

/**
 * Consumption maths (pure; shared by the screen and the server, unit-tested).
 * gross per batch = qty × (1 + wastage%)  ·  per unit = gross ÷ batch size
 */
const round = (v: number, dp = 4) => Math.round(v * 10 ** dp) / 10 ** dp;

export function grossPerBatch(line: Pick<BomLineDTO, "qty" | "wastagePct">): number {
  return line.qty * (1 + line.wastagePct / 100);
}

export function perUnit(line: Pick<BomLineDTO, "qty" | "wastagePct">, outputQty: number): number {
  if (!(outputQty > 0)) return NaN;
  return grossPerBatch(line) / outputQty;
}

/** Materials needed to make `planned` units of the product. */
export function requirement(lines: Pick<BomLineDTO, "componentId" | "qty" | "wastagePct">[], outputQty: number, planned: number) {
  return lines.map((l) => ({ componentId: l.componentId, qty: round(perUnit(l, outputQty) * planned) }));
}

export function formatAmount(v: number, maxDp = 4): string {
  if (!Number.isFinite(v)) return "—";
  return v.toLocaleString("en-IN", { maximumFractionDigits: maxDp });
}
