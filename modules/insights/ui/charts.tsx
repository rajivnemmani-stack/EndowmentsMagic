"use client";
import { useState } from "react";
import { useI18n } from "@/modules/platform/client";

/**
 * Small hand-built SVG charts for the EO dashboard (dataviz method: thin marks, recessive grid,
 * one axis, legend + selective direct labels, hover tooltips, colour follows the entity).
 */

/** categorical slots (reference palette, light) — assigned to entities in a fixed order */
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const INK = { primary: "#191919", secondary: "#666666", grid: "#e7e7e7", axis: "#c2c2c2", surface: "#ffffff" };
/** two ordinal steps of one hue (for parts of one whole, so they never look like entities) */
const ORDINAL = { dark: "#1757ac", light: "#84b9f3" };

/** ₹ in Indian units: 950 · 12.4 K · 3.2 L · 1.05 Cr */
export function inr(n: number, exact = false): string {
  if (exact) return `₹${Math.round(n).toLocaleString("en-IN")}`;
  const a = Math.abs(n);
  if (a >= 1e7) return `₹${(n / 1e7).toFixed(a >= 1e8 ? 1 : 2)} Cr`;
  if (a >= 1e5) return `₹${(n / 1e5).toFixed(a >= 1e6 ? 1 : 2)} L`;
  if (a >= 1e3) return `₹${(n / 1e3).toFixed(1)} K`;
  return `₹${Math.round(n)}`;
}

function niceMax(v: number): { max: number; step: number } {
  if (v <= 0) return { max: 1, step: 1 };
  const raw = v / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw)!;
  return { max: Math.ceil(v / step) * step, step };
}

type Tip = { x: string; y: string; html: React.ReactNode } | null;

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div role="tooltip" className="pointer-events-none absolute z-10 min-w-40 rounded-md border border-black/10 bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left: tip.x, top: tip.y, transform: "translate(-50%, calc(-100% - 10px))" }}>
      {tip.html}
    </div>
  );
}

function Legend({ items }: { items: { name: string; color: string }[] }) {
  if (items.length < 2) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: INK.secondary }}>
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

/** Multi-series line chart with a crosshair tooltip. */
export function LineChart({ labels, series, height = 240, lastPartial = false }: {
  labels: string[];
  series: { name: string; color: string; values: number[] }[];
  height?: number;
  /** the last point is a period still running: drawn dashed, labelled "so far" */
  lastPartial?: boolean;
}) {
  const { tr } = useI18n();
  const W = 720;
  const pad = { l: 56, r: 96, t: 12, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const { max, step } = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const x = (i: number) => pad.l + (labels.length < 2 ? iw / 2 : (i / (labels.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const [hover, setHover] = useState<number | null>(null);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const every = Math.ceil(labels.length / 8);

  function move(e: React.MouseEvent<SVGRectElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * iw;
    setHover(Math.max(0, Math.min(labels.length - 1, Math.round((fx / iw) * (labels.length - 1)))));
  }
  const tip: Tip =
    hover === null
      ? null
      : {
          // percentages of the (responsive) chart box
          x: `${(x(hover) / W) * 100}%`,
          y: `${(y(Math.max(...series.map((s) => s.values[hover]))) / height) * 100}%`,
          html: (
            <>
              <div className="mb-1 font-semibold" style={{ color: INK.primary }}>{labels[hover]}{lastPartial && hover === labels.length - 1 ? ` ${tr("(so far)")}` : ""}</div>
              {series.map((s) => (
                <div key={s.name} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5" style={{ color: INK.secondary }}>
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}
                  </span>
                  <span className="tabular-nums" style={{ color: INK.primary }}>{inr(s.values[hover], true)}</span>
                </div>
              ))}
            </>
          ),
        };

  // end labels only when few series and they don't collide
  const ends = series.map((s) => ({ s, v: s.values.at(-1) ?? 0 })).sort((a, b) => b.v - a.v);
  const showEnds = series.length <= 4 && ends.every((e, i) => i === 0 || y(e.v) - y(ends[i - 1].v) >= 13);

  return (
    <div className="relative">
      <Legend items={series} />
      <div className="relative">
      <svg viewBox={`0 0 ${W} ${height}`} className="block h-auto w-full" role="img" aria-label={tr("Sales trend: {names}", { names: series.map((s) => s.name).join(", ") })}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? INK.axis : INK.grid} strokeWidth={1} />
            <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill={INK.secondary} className="tabular-nums">{inr(t)}</text>
          </g>
        ))}
        {labels.map((l, i) => (labels.length - 1 - i) % every === 0 && (
          <text key={l} x={x(i)} y={height - 8} textAnchor="middle" fontSize={11} fill={INK.secondary}>{i === labels.length - 1 && lastPartial ? `${l} ${tr("(so far)")}` : l}</text>
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke={INK.axis} strokeWidth={1} />}
        {series.map((s) => (
          <g key={s.name}>
            <polyline fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
              points={(lastPartial ? s.values.slice(0, -1) : s.values).map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
            {lastPartial && s.values.length > 1 && (
              <line x1={x(s.values.length - 2)} y1={y(s.values.at(-2)!)} x2={x(s.values.length - 1)} y2={y(s.values.at(-1)!)} stroke={s.color} strokeWidth={2} strokeDasharray="4 4" strokeLinecap="round" />
            )}
            {hover !== null && <circle cx={x(hover)} cy={y(s.values[hover])} r={4.5} fill={s.color} stroke={INK.surface} strokeWidth={2} />}
            {showEnds && (
              <text x={x(s.values.length - 1) + 8} y={y(s.values.at(-1) ?? 0) + 4} fontSize={11} fill={INK.primary} className="tabular-nums">
                {inr(s.values.at(-1) ?? 0)}
              </text>
            )}
          </g>
        ))}
        <rect x={pad.l} y={pad.t} width={iw} height={ih} fill="transparent" onMouseMove={move} onMouseLeave={() => setHover(null)} />
      </svg>
      <Tooltip tip={tip} />
      </div>
    </div>
  );
}

/** Horizontal bars, value at the tip. Optional target tick (e.g. projection) per bar. */
export function BarList({ rows, format = (v: number) => inr(v) }: {
  rows: { key: string | number; label: string; value: number; color: string; target?: number | null; detail?: string }[];
  format?: (v: number) => string;
}) {
  const { tr } = useI18n();
  const max = Math.max(1, ...rows.flatMap((r) => [r.value, r.target ?? 0]));
  const [tip, setTip] = useState<number | null>(null);
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={r.key} className="relative grid grid-cols-[minmax(7rem,11rem)_1fr] items-center gap-3 text-sm"
          onMouseEnter={() => setTip(i)} onMouseLeave={() => setTip(null)}>
          <span className="truncate" style={{ color: INK.primary }} title={r.label}>{r.label}</span>
          <span className="relative flex h-5 items-center">
            <span className="h-3.5 shrink-0 rounded-r-[4px]" style={{ width: `${Math.max(0.5, (r.value / max) * 70)}%`, background: r.color }} />
            {/* keep the value clear of the target mark */}
            {r.target != null && r.target > r.value && <span className="shrink-0" style={{ width: `${((r.target - r.value) / max) * 70}%` }} />}
            <span className="ml-2 whitespace-nowrap text-xs tabular-nums" style={{ color: INK.primary }}>{format(r.value)}</span>
            {r.target != null && r.target > 0 && (
              <span aria-hidden className="absolute top-0 h-5 w-0.5" style={{ left: `${(r.target / max) * 70}%`, background: INK.primary }} title={tr("Target {amount}", { amount: format(r.target) })} />
            )}
          </span>
          {tip === i && r.detail && (
            <span role="tooltip" className="absolute left-1/2 top-0 z-10 -translate-y-full whitespace-nowrap rounded-md border border-black/10 bg-white px-2 py-1 text-xs shadow">{r.detail}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** One whole split into two parts per row (e.g. bought vs donated), 2px surface gap between. */
export function SplitBars({ rows, parts }: {
  rows: { key: number; label: string; a: number; b: number }[];
  parts: { a: string; b: string };
}) {
  const max = Math.max(1, ...rows.map((r) => r.a + r.b));
  return (
    <div>
      <Legend items={[{ name: parts.a, color: ORDINAL.dark }, { name: parts.b, color: ORDINAL.light }]} />
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.key} className="grid grid-cols-[minmax(7rem,11rem)_1fr] items-center gap-3 text-sm" title={`${parts.a}: ${inr(r.a, true)} · ${parts.b}: ${inr(r.b, true)}`}>
            <span className="truncate">{r.label}</span>
            <span className="flex h-5 items-center gap-[2px]">
              {r.a > 0 && <span className="h-3.5" style={{ width: `${(r.a / max) * 70}%`, background: ORDINAL.dark, borderRadius: r.b > 0 ? 0 : "0 4px 4px 0" }} />}
              {r.b > 0 && <span className="h-3.5 rounded-r-[4px]" style={{ width: `${(r.b / max) * 70}%`, background: ORDINAL.light }} />}
              <span className="ml-2 whitespace-nowrap text-xs tabular-nums">{inr(r.a + r.b)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
