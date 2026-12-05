/**
 * Deterministic reader for the printed projection form. No AI, no network.
 *
 *  1. QR code (found by the caller with jsQR) → sheet id, period, item ids per row, page orientation
 *  2. Page → photo mapping from the 4 corner squares; if they are missing (printed without
 *     background graphics, cropped photo, scan) fall back to the QR code's own corners
 *  3. Snap each row onto its printed quantity box (corrects small mapping errors per row)
 *  4. Split the handwritten number into digits (+ decimal point), classify each with the digit CNN
 *  5. Assemble quantities; anything unsure is flagged for review, never silently accepted
 *
 * Pure functions over a grayscale image so it runs (and is tested) in Node and the browser alike.
 */
import { MARKERS, QR, decodeFormQr, qtyBox, type FormPageInfo, type Rect } from "../form-layout";
import { validateQtyNumber } from "@/modules/platform/client";
import type { ItemDTO } from "@/modules/catalog/client";
import type { OcrRow } from "../types";
import type { DigitModel } from "./digit-model";
import { applyH, homographyFrom4, type Homography, type Pt } from "./homography";

export interface GrayImage {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

export interface QrHit {
  text: string;
  topLeft: Pt;
  topRight: Pt;
  bottomLeft: Pt;
  bottomRight: Pt;
}

/** Below this per-digit probability the row is flagged for the EO to check. */
const DIGIT_CONFIDENCE_MIN = 0.9;

export type FormReadResult =
  | {
      ok: true;
      info: FormPageInfo;
      rows: OcrRow[];
      /** rows that had ink but could not become a valid quantity — EO must type these */
      issues: { itemId: number; reason: string; read: string }[];
      h: Homography;
      /** how the page was located: corner squares, or the QR code alone */
      method: "markers" | "qr";
    }
  | { ok: false; error: "bad_qr" | "markers" | "wrong_items" };

// ---------------------------------------------------------------------------------------------
// 1+2. Marker detection
// ---------------------------------------------------------------------------------------------

interface Blob {
  area: number;
  cx: number;
  cy: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Downscale (box filter) so the long side is ≈ target px. */
function downscale(img: GrayImage, target: number): { img: GrayImage; scale: number } {
  const f = Math.max(1, Math.round(Math.max(img.width, img.height) / target));
  if (f === 1) return { img, scale: 1 };
  const w = Math.floor(img.width / f);
  const h = Math.floor(img.height / f);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = 0; dy < f; dy++)
        for (let dx = 0; dx < f; dx++) s += img.data[(y * f + dy) * img.width + x * f + dx];
      out[y * w + x] = s / (f * f);
    }
  return { img: { data: out, width: w, height: h }, scale: f };
}

/** Dark-pixel mask using a local-mean (integral image) threshold — tolerant of uneven lighting. */
function darkMask(img: GrayImage, win: number, ratio: number): Uint8Array {
  const { width: w, height: h, data } = img;
  const integ = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += data[y * w + x];
      integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(1, win >> 1);
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum =
        integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1] - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0];
      const mean = sum / ((y1 - y0) * (x1 - x0));
      mask[y * w + x] = data[y * w + x] < mean * ratio && data[y * w + x] < 140 ? 1 : 0;
    }
  }
  return mask;
}

function blobs(mask: Uint8Array, w: number, h: number, minArea: number): Blob[] {
  const seen = new Uint8Array(w * h);
  const out: Blob[] = [];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || seen[i]) continue;
    const b: Blob = { area: 0, cx: 0, cy: 0, minX: w, maxX: 0, minY: h, maxY: 0 };
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      b.area++;
      b.cx += x;
      b.cy += y;
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
      const visit = (q: number) => {
        if (mask[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      };
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (y > 0) visit(p - w);
      if (y < h - 1) visit(p + w);
    }
    if (b.area >= minArea) {
      b.cx /= b.area;
      b.cy /= b.area;
      out.push(b);
    }
  }
  return out;
}

function* combos4(n: number) {
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) yield [a, b, c, d];
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Finds the 4 corner squares and returns the page→image homography.
 * The QR code gives the page's orientation (so a sideways/upside-down photo still works) and
 * a position check: the QR must land where the layout says it should.
 */
export function locatePage(img: GrayImage, qr: QrHit): Homography | null {
  const { img: small, scale } = downscale(img, 1000);
  const mask = darkMask(small, Math.round(Math.max(small.width, small.height) / 6), 0.7);
  const minSide = Math.max(small.width, small.height) * 0.012;
  const cands = blobs(mask, small.width, small.height, minSide * minSide)
    .filter((b) => {
      const bw = b.maxX - b.minX + 1;
      const bh = b.maxY - b.minY + 1;
      const aspect = bw / bh;
      return aspect > 0.55 && aspect < 1.8 && b.area / (bw * bh) > 0.6;
    })
    .sort((a, b) => b.area - a.area)
    .slice(0, 14)
    .map((b) => ({ ...b, cx: (b.cx + 0.5) * scale - 0.5, cy: (b.cy + 0.5) * scale - 0.5 }));
  if (cands.length < 4) return null;

  // page axes from the QR code's own orientation
  const qrW = dist(qr.topLeft, qr.topRight);
  const right = { x: (qr.topRight.x - qr.topLeft.x) / qrW, y: (qr.topRight.y - qr.topLeft.y) / qrW };
  const qrH = dist(qr.topLeft, qr.bottomLeft);
  const down = { x: (qr.bottomLeft.x - qr.topLeft.x) / qrH, y: (qr.bottomLeft.y - qr.topLeft.y) / qrH };
  const qrCenter = {
    x: (qr.topLeft.x + qr.topRight.x + qr.bottomLeft.x + qr.bottomRight.x) / 4,
    y: (qr.topLeft.y + qr.topRight.y + qr.bottomLeft.y + qr.bottomRight.y) / 4,
  };
  const qrPxPerMm = (qrW + qrH) / 2 / QR.size;

  const pageCorners = [MARKERS.tl, MARKERS.tr, MARKERS.bl, MARKERS.br];
  const qrMid = { x: QR.x + QR.size / 2, y: QR.y + QR.size / 2 };
  let best: { h: Homography; score: number } | null = null;

  for (const idx of combos4(cands.length)) {
    const pts = idx.map((i) => cands[i]);
    const uv = pts.map((p) => ({ p, u: p.cx * right.x + p.cy * right.y, v: p.cx * down.x + p.cy * down.y }));
    const tl = uv.reduce((a, b) => (b.u + b.v < a.u + a.v ? b : a));
    const br = uv.reduce((a, b) => (b.u + b.v > a.u + a.v ? b : a));
    const tr = uv.reduce((a, b) => (b.u - b.v > a.u - a.v ? b : a));
    const bl = uv.reduce((a, b) => (b.u - b.v < a.u - a.v ? b : a));
    if (new Set([tl, tr, bl, br]).size !== 4) continue;
    const areas = pts.map((p) => p.area);
    if (Math.max(...areas) / Math.min(...areas) > 3.5) continue;
    const top = Math.hypot(tr.u - tl.u, tr.v - tl.v);
    const left = Math.hypot(bl.u - tl.u, bl.v - tl.v);
    const ratio = left / top;
    const expected = (MARKERS.bl.y - MARKERS.tl.y) / (MARKERS.tr.x - MARKERS.tl.x);
    if (ratio < expected * 0.7 || ratio > expected * 1.35) continue;
    // markers should be ≈10 mm at the QR's scale (generous: perspective varies across the page)
    const markerPx = Math.sqrt(Math.min(...areas)) * scale;
    if (markerPx < qrPxPerMm * 4 || markerPx > qrPxPerMm * 25) continue;
    let h: Homography;
    try {
      h = homographyFrom4(
        pageCorners,
        [tl, tr, bl, br].map((q) => ({ x: q.p.cx, y: q.p.cy })),
      );
    } catch {
      continue;
    }
    const predicted = applyH(h, qrMid);
    const err = dist(predicted, qrCenter) / qrPxPerMm; // in mm
    if (err > 6) continue;
    const score = Math.min(...areas) - err * 50;
    if (!best || score > best.score) best = { h, score };
  }
  return best?.h ?? null;
}


/**
 * Fallback when the corner squares are not in the photo: an affine page mapping from the QR
 * code's three finder-pattern corners. Less exact far from the QR, which is why every row is
 * then snapped onto its own printed box (refineBox).
 */
export function locatePageFromQr(qr: QrHit): Homography | null {
  const fourth = {
    x: qr.topRight.x + qr.bottomLeft.x - qr.topLeft.x,
    y: qr.topRight.y + qr.bottomLeft.y - qr.topLeft.y,
  };
  try {
    return homographyFrom4(
      [
        { x: QR.x, y: QR.y },
        { x: QR.x + QR.size, y: QR.y },
        { x: QR.x, y: QR.y + QR.size },
        { x: QR.x + QR.size, y: QR.y + QR.size },
      ],
      [qr.topLeft, qr.topRight, qr.bottomLeft, fourth],
    );
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// 3. Snap to the printed box
// ---------------------------------------------------------------------------------------------

const PX_PER_MM = 8;

function bilinear(img: GrayImage, x: number, y: number): number {
  const { width: w, height: h, data } = img;
  if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 255;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * w + x0;
  return (
    data[i] * (1 - fx) * (1 - fy) + data[i + 1] * fx * (1 - fy) + data[i + w] * (1 - fx) * fy + data[i + w + 1] * fx * fy
  );
}

/** Points along a rectangle's outline, `off` mm outside (+) or inside (−) it. */
function outline(r: Rect, off: number, step = 0.5): Pt[] {
  const x0 = r.x - off, x1 = r.x + r.w + off, y0 = r.y - off, y1 = r.y + r.h + off;
  const pts: Pt[] = [];
  for (let x = x0 + 1; x <= x1 - 1; x += step) pts.push({ x, y: y0 }, { x, y: y1 });
  for (let y = y0 + 1; y <= y1 - 1; y += step) pts.push({ x: x0, y }, { x: x1, y });
  return pts;
}

/**
 * Searches a small window (±4 mm) for the offset where the printed box border is darkest
 * compared with just inside it. Returns null when no box is visible there.
 */
export function refineBox(img: GrayImage, h: Homography, r: Rect): { rect: Rect; contrast: number } | null {
  const edge = outline(r, 0);
  const inner = outline(r, -1.0);
  const outer = outline(r, 0.8);
  const at = (x: number, y: number) => 255 - bilinear(img, ...xy(applyH(h, { x, y })));
  const dark = (pts: Pt[], dx: number, dy: number) => Float32Array.from(pts, (p) => at(p.x + dx, p.y + dy)).sort();
  // the printed border is only ~0.35 mm: take the darkest of a few samples across it
  const T = 0.2;
  const darkLine = (pts: Pt[], dx: number, dy: number) =>
    Float32Array.from(pts, (p) =>
      Math.max(at(p.x + dx, p.y + dy), at(p.x + dx + T, p.y + dy), at(p.x + dx - T, p.y + dy), at(p.x + dx, p.y + dy + T), at(p.x + dx, p.y + dy - T)),
    ).sort();
  const pct = (a: Float32Array, q: number) => a[Math.floor(q * (a.length - 1))];
  // percentiles, not means: handwriting crossing the border/ring, or a ruled line under one edge,
  // can't outvote "most of the outline is dark and both sides of it are paper"
  const score = (dx: number, dy: number) => {
    const e = pct(darkLine(edge, dx, dy), 0.3);
    const background = Math.max(pct(dark(inner, dx, dy), 0.6), pct(dark(outer, dx, dy), 0.6));
    return e - background - 1.5 * Math.hypot(dx, dy); // slight preference for the predicted spot
  };
  let best = { dx: 0, dy: 0, s: -Infinity };
  for (let dy = -4; dy <= 4; dy += 0.5)
    for (let dx = -4; dx <= 4; dx += 0.5) {
      const s = score(dx, dy);
      if (s > best.s) best = { dx, dy, s };
    }
  const c = { ...best };
  for (let dy = c.dy - 0.375; dy <= c.dy + 0.375; dy += 0.125)
    for (let dx = c.dx - 0.375; dx <= c.dx + 0.375; dx += 0.125) {
      const s = score(dx, dy);
      if (s > best.s) best = { dx, dy, s };
    }
  if (best.s < 30) return null;
  return { rect: { ...r, x: r.x + best.dx, y: r.y + best.dy }, contrast: best.s };
}

const xy = (p: Pt): [number, number] => [p.x, p.y];

// ---------------------------------------------------------------------------------------------
// 4. Inside the box: ink → digit tokens
// ---------------------------------------------------------------------------------------------

/** mm sampled around the box: handwriting often spills over the border a little */
const SPILL = 1.6;
/** mm either side of the printed border that is blanked out before looking for ink */
const BORDER_BAND = 0.6;

interface InkField {
  /** ink strength 0..1 */
  s: Float32Array;
  w: number;
  h: number;
  /** box interior in patch px */
  inner: { x0: number; y0: number; x1: number; y1: number };
}

/** Rectified, border-free ink map of one quantity box (plus a little spill-over margin). */
export function sampleField(img: GrayImage, h: Homography, box: Rect): InkField | null {
  const w = Math.round((box.w + 2 * SPILL) * PX_PER_MM);
  const hh = Math.round((box.h + 2 * SPILL) * PX_PER_MM);
  const g = new Float32Array(w * hh);
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < w; x++) {
      const p = applyH(h, { x: box.x - SPILL + (x + 0.5) / PX_PER_MM, y: box.y - SPILL + (y + 0.5) / PX_PER_MM });
      g[y * w + x] = bilinear(img, p.x, p.y);
    }
  const sorted = Float32Array.from(g).sort();
  const paper = sorted[Math.floor(0.85 * (sorted.length - 1))];
  const darkest = sorted[Math.floor(0.003 * (sorted.length - 1))];
  const span = Math.max(paper - darkest, 80);
  const s = new Float32Array(w * hh);
  const bx0 = SPILL * PX_PER_MM, by0 = SPILL * PX_PER_MM;
  const bx1 = (SPILL + box.w) * PX_PER_MM, by1 = (SPILL + box.h) * PX_PER_MM;
  const band = BORDER_BAND * PX_PER_MM;
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < w; x++) {
      const nearV = (Math.abs(x - bx0) < band || Math.abs(x - bx1) < band) && y > by0 - band && y < by1 + band;
      const nearH = (Math.abs(y - by0) < band || Math.abs(y - by1) < band) && x > bx0 - band && x < bx1 + band;
      if (nearV || nearH) continue; // printed border
      s[y * w + x] = Math.min(1, Math.max(0, (paper - g[y * w + x]) / span));
    }
  if (paper - darkest < 40) return { s: new Float32Array(w * hh), w, h: hh, inner: { x0: bx0, y0: by0, x1: bx1, y1: by1 } };
  return { s, w, h: hh, inner: { x0: bx0 + band, y0: by0 + band, x1: bx1 - band, y1: by1 - band } };
}

interface Comp {
  pixels: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
}

function components(mask: Uint8Array, w: number, h: number): Comp[] {
  const seen = new Uint8Array(w * h);
  const out: Comp[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || seen[i]) continue;
    const c: Comp = { pixels: [], minX: w, maxX: 0, minY: h, maxY: 0, cx: 0, cy: 0 };
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      c.pixels.push(p);
      c.cx += x;
      c.cy += y;
      if (x < c.minX) c.minX = x;
      if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y;
      if (y > c.maxY) c.maxY = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (mask[q] && !seen[q]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
    }
    c.cx /= c.pixels.length;
    c.cy /= c.pixels.length;
    out.push(c);
  }
  return out;
}

type DigitTok = { kind: "digit"; pixels: number[]; minX: number; maxX: number; minY: number; maxY: number; split: boolean };
type Token =
  | { kind: "dot"; area: number }
  | (DigitTok & {
      /** for blobs wider than tall: the same ink cut into n digits (touching digits?) */
      splitAlt?: DigitTok[];
    });

/**
 * Splits the ink in the box into left-to-right tokens: digits and a decimal point.
 * Pieces of one digit (e.g. the top bar of a 5) are merged by horizontal overlap; digits that
 * touch are cut at the thinnest column and marked `split` (always sent for review).
 */
export function segmentField(f: InkField): Token[] {
  const { s, w, h, inner } = f;
  const bin = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) bin[i] = s[i] > 0.4 ? 1 : 0;
  let comps = components(bin, w, h).filter(
    (c) =>
      c.pixels.length >= 10 &&
      // must belong to this box (centre inside the interior), not the row above/below
      c.cx > inner.x0 && c.cx < inner.x1 && c.cy > inner.y0 - 4 && c.cy < inner.y1 + 4 &&
      // not a ruled line / underline
      !(c.maxY - c.minY <= 3 && c.maxX - c.minX > 40),
  );
  if (!comps.length) return [];

  const heights = comps.map((c) => c.maxY - c.minY + 1).sort((a, b) => b - a);
  const H = heights.filter((x) => x >= heights[0] * 0.5)[Math.floor(heights.filter((x) => x >= heights[0] * 0.5).length / 2)];
  const bandTop = Math.min(...comps.filter((c) => c.maxY - c.minY + 1 >= H * 0.5).map((c) => c.minY));

  // decimal point: small, roundish, in the lower half of the writing
  const isDot = (c: Comp) => {
    const bw = c.maxX - c.minX + 1, bh = c.maxY - c.minY + 1;
    return bh <= H * 0.32 && bw <= H * 0.38 && c.cy > bandTop + H * 0.55 && c.pixels.length >= 14;
  };
  const dots = comps.filter(isDot);
  comps = comps.filter((c) => !isDot(c));

  // merge pieces that overlap horizontally (one digit drawn in several strokes)
  comps.sort((a, b) => a.minX - b.minX);
  const groups: Comp[] = [];
  for (const c of comps) {
    const g = groups[groups.length - 1];
    if (g) {
      const overlap = Math.min(g.maxX, c.maxX) - Math.max(g.minX, c.minX);
      const narrower = Math.min(g.maxX - g.minX, c.maxX - c.minX) + 1;
      if (overlap >= narrower * 0.4) {
        g.pixels.push(...c.pixels);
        g.minX = Math.min(g.minX, c.minX);
        g.maxX = Math.max(g.maxX, c.maxX);
        g.minY = Math.min(g.minY, c.minY);
        g.maxY = Math.max(g.maxY, c.maxY);
        continue;
      }
    }
    groups.push({ ...c, pixels: [...c.pixels] });
  }

  const tokens: (Token & { x: number })[] = [];
  for (const g of groups) {
    const gh = g.maxY - g.minY + 1;
    const gw = g.maxX - g.minX + 1;
    if (gh < H * 0.35) continue; // stray mark
    const whole = { kind: "digit" as const, split: false, pixels: g.pixels, minX: g.minX, maxX: g.maxX, minY: g.minY, maxY: g.maxY };
    if (gw > gh * 1.15 && gh >= H * 0.5) {
      // could be one wide digit (a flourished 5, a wide 0) or touching digits → offer both readings
      const n = Math.max(2, Math.min(5, Math.round(gw / (0.62 * H))));
      const col = new Float32Array(gw);
      for (const p of g.pixels) col[(p % w) - g.minX] += 1;
      const cuts = [g.minX];
      for (let k = 1; k < n; k++) {
        const target = gw * (k / n);
        let bestX = Math.round(target), bestV = Infinity;
        for (let x = Math.round(target - (gw / n) * 0.3); x <= Math.round(target + (gw / n) * 0.3); x++) {
          if (x <= 0 || x >= gw) continue;
          if (col[x] < bestV) { bestV = col[x]; bestX = x; }
        }
        cuts.push(g.minX + bestX);
      }
      cuts.push(g.maxX + 1);
      const parts: DigitTok[] = [];
      for (let k = 0; k < n; k++) {
        const px = g.pixels.filter((p) => { const x = p % w; return x >= cuts[k] && x < cuts[k + 1]; });
        if (px.length) parts.push({ kind: "digit", split: true, ...bbox(px, w) });
      }
      tokens.push({ ...whole, x: g.minX, splitAlt: parts });
    } else {
      tokens.push({ ...whole, x: g.minX });
    }
  }
  for (const d of dots) tokens.push({ kind: "dot", area: d.pixels.length, x: d.cx });
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- drop the sort key
  return tokens.sort((a, b) => a.x - b.x).map(({ x: _x, ...t }) => t as Token);
}

function bbox(px: number[], w: number) {
  let minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
  for (const p of px) {
    const x = p % w, y = (p - x) / w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { pixels: px, minX, maxX, minY, maxY };
}

/** One digit's ink → 28×28 MNIST input (white on black, fitted to 20×20, centred by mass). */
function digitToMnist(f: InkField, t: DigitTok): Float32Array {
  const { s, w } = f;
  const mine = new Set(t.pixels);
  const val = (x: number, y: number) => {
    if (x < t.minX || x > t.maxX || y < t.minY || y > t.maxY) return 0;
    const i = y * w + x;
    return mine.has(i) ? s[i] : 0;
  };
  const bw = t.maxX - t.minX + 1;
  const bh = t.maxY - t.minY + 1;
  const scale = 20 / Math.max(bw, bh);
  const tw = Math.max(1, Math.round(bw * scale));
  const th = Math.max(1, Math.round(bh * scale));
  const small = new Float32Array(tw * th);
  for (let ty = 0; ty < th; ty++)
    for (let tx = 0; tx < tw; tx++) {
      const sx0 = t.minX + tx / scale, sx1 = t.minX + (tx + 1) / scale;
      const sy0 = t.minY + ty / scale, sy1 = t.minY + (ty + 1) / scale;
      let sum = 0, n = 0;
      for (let yy = Math.floor(sy0); yy < Math.ceil(sy1); yy++)
        for (let xx = Math.floor(sx0); xx < Math.ceil(sx1); xx++) {
          sum += val(xx, yy);
          n++;
        }
      small[ty * tw + tx] = n ? sum / n : 0;
    }
  // thicken thin pen strokes towards MNIST stroke width
  const thick = new Float32Array(tw * th);
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      let m = small[y * tw + x];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < tw && yy < th) m = Math.max(m, small[yy * tw + xx] * 0.6);
      }
      thick[y * tw + x] = Math.min(1, m * 1.4);
    }
  let mx = 0, my = 0, mass = 0;
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      const v = thick[y * tw + x];
      mx += x * v;
      my += y * v;
      mass += v;
    }
  const out = new Float32Array(784);
  const offX = mass ? Math.round(14 - mx / mass) : 4;
  const offY = mass ? Math.round(14 - my / mass) : 4;
  for (let y = 0; y < th; y++)
    for (let x = 0; x < tw; x++) {
      const X = x + Math.max(0, Math.min(28 - tw, offX)), Y = y + Math.max(0, Math.min(28 - th, offY));
      out[Y * 28 + X] = thick[y * tw + x];
    }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 5. Assemble quantities
// ---------------------------------------------------------------------------------------------

export type ReadToken = { kind: "digit"; digit: number; confidence: number; split?: boolean } | { kind: "dot"; area: number };

type Assembled =
  | { kind: "empty" }
  | { kind: "value"; value: number; confidence: number; reason?: string }
  | { kind: "invalid"; read: string; reason: string };

/** Classified tokens → quantity. Unsure → review; impossible → invalid (EO types it). */
export function assembleQty(tokens: ReadToken[], allowDecimal: boolean): Assembled {
  const digits = tokens.filter((t) => t.kind === "digit") as Extract<ReadToken, { kind: "digit" }>[];
  if (!digits.length) return { kind: "empty" };
  // ignore a dot before the first or after the last digit (stray mark / full stop)
  const firstD = tokens.findIndex((t) => t.kind === "digit");
  const lastD = tokens.length - 1 - [...tokens].reverse().findIndex((t) => t.kind === "digit");
  const core = tokens.slice(firstD, lastD + 1);
  const dotIdx = core.map((t, i) => (t.kind === "dot" ? i : -1)).filter((i) => i >= 0);
  const text = core.map((t) => (t.kind === "dot" ? "." : t.digit)).join("");
  if (dotIdx.length > 1) return { kind: "invalid", read: text, reason: "format" };

  const intLen = dotIdx.length ? dotIdx[0] : core.length;
  const decLen = dotIdx.length ? core.length - dotIdx[0] - 1 : 0;
  if (intLen > 5) return { kind: "invalid", read: text, reason: "over_max" };
  if (decLen > 2) return { kind: "invalid", read: text, reason: "decimals" };

  const value = Number(text);
  const confidence = Math.min(...digits.map((d) => d.confidence));
  const decimalsAreZero = decLen === 0 || /\.0*$/.test(text);
  if (!allowDecimal && dotIdx.length && !decimalsAreZero) return { kind: "invalid", read: text, reason: "whole" };

  const v = validateQtyNumber(allowDecimal ? value : Math.trunc(value), allowDecimal);
  if (!v.ok) return { kind: "invalid", read: text, reason: v.error === "min" ? "zero" : v.error === "max" ? "over_max" : v.error };

  let reason: string | undefined;
  if (digits.some((d) => d.split)) reason = "touching";
  else if (confidence < DIGIT_CONFIDENCE_MIN) reason = "low_confidence";
  else if (dotIdx.length) {
    const dot = core[dotIdx[0]] as Extract<ReadToken, { kind: "dot" }>;
    if (dot.area < 25 || !allowDecimal) reason = "decimal_point"; // faint dot could be a speck
  }
  return { kind: "value", value: v.value, confidence, reason };
}

/** Full pipeline for one photographed page. */
export function readForm(img: GrayImage, qr: QrHit, items: ItemDTO[], model: DigitModel): FormReadResult {
  const info = decodeFormQr(qr.text);
  if (!info) return { ok: false, error: "bad_qr" };
  const byId = new Map(items.map((i) => [i.id, i]));
  if (info.itemIds.some((id) => !byId.has(id))) return { ok: false, error: "wrong_items" };

  let method: "markers" | "qr" = "markers";
  let h = locatePage(img, qr);
  if (!h) {
    method = "qr";
    h = locatePageFromQr(qr);
  }
  if (!h) return { ok: false, error: "markers" };

  const rows: OcrRow[] = [];
  const issues: { itemId: number; reason: string; read: string }[] = [];
  let found = 0;
  info.itemIds.forEach((itemId, rowIndex) => {
    const item = byId.get(itemId)!;
    const box = refineBox(img, h, qtyBox(rowIndex));
    if (!box) {
      issues.push({ itemId, reason: "box_not_found", read: "" });
      return;
    }
    found++;
    const field = sampleField(img, h, box.rect);
    if (!field) return;
    const tokens: ReadToken[] = segmentField(field).flatMap((t): ReadToken[] => {
      if (t.kind === "dot") return [t];
      const p = model.predict(digitToMnist(field, t));
      const asOne: ReadToken = { kind: "digit", digit: p.digit, confidence: p.confidence, split: false };
      if (!t.splitAlt) return [asOne];
      const parts = t.splitAlt.map((s) => model.predict(digitToMnist(field, s)));
      const partsConf = Math.min(...parts.map((q) => q.confidence));
      const aspect = (t.maxX - t.minX + 1) / (t.maxY - t.minY + 1);
      // a confident single digit that isn't absurdly wide stays one digit
      if (p.confidence >= DIGIT_CONFIDENCE_MIN && aspect <= 1.6 && p.confidence >= partsConf) return [asOne];
      if (partsConf > p.confidence)
        return parts.map((q) => ({ kind: "digit", digit: q.digit, confidence: q.confidence, split: true }));
      return [{ ...asOne, confidence: Math.min(p.confidence, DIGIT_CONFIDENCE_MIN - 0.01) }]; // unsure → review
    });
    const r = assembleQty(tokens, item.allowDecimal);
    if (r.kind === "value")
      rows.push({ itemId, qty: r.value, confidence: r.confidence, needsReview: !!r.reason, reason: r.reason });
    else if (r.kind === "invalid") issues.push({ itemId, reason: r.reason, read: r.read });
  });
  // if most boxes are not where they should be, the page was not located — don't guess
  if (info.itemIds.length && found < Math.ceil(info.itemIds.length / 2)) return { ok: false, error: "markers" };
  return { ok: true, info, rows, issues, h, method };
}
