import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as ort from "onnxruntime-web";
import { MARKERS, MARKER_SIZE, QR, qtyBox, type Rect } from "@/modules/capture/form-layout";
import { loadDigitModel } from "@/modules/capture/ocr/digit-model";
import {
  assembleQty, locatePage, locatePageFromQr, refineBox, sampleField, segmentField,
  type GrayImage, type ReadToken,
} from "@/modules/capture/ocr/form-reader";
import { applyH, homographyFrom4, type Homography, type Pt } from "@/modules/capture/ocr/homography";

const modelBytes = new Uint8Array(readFileSync(path.join(__dirname, "../../public/models/digits.onnx")));

describe("digit model (pure TS) matches onnxruntime", () => {
  it("logits agree on random inputs", async () => {
    const mine = loadDigitModel(modelBytes);
    const sess = await ort.InferenceSession.create(modelBytes);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let t = 0; t < 10; t++) {
      const img = new Float32Array(784).map(() => (rnd() < 0.2 ? rnd() : 0));
      const out = await sess.run({ Input3: new ort.Tensor("float32", img, [1, 1, 28, 28]) });
      const ref = out[sess.outputNames[0]].data as Float32Array;
      const got = mine.logits(img);
      for (let i = 0; i < 10; i++) expect(Math.abs(ref[i] - got[i])).toBeLessThan(1e-4);
    }
  });
});

describe("homography", () => {
  it("maps the 4 control points exactly", () => {
    const src = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 20 }, { x: 10, y: 20 }];
    const dst = [{ x: 5, y: 7 }, { x: 105, y: 12 }, { x: 2, y: 220 }, { x: 110, y: 215 }];
    const h = homographyFrom4(src, dst);
    src.forEach((p, i) => {
      const q = applyH(h, p);
      expect(q.x).toBeCloseTo(dst[i].x, 6);
      expect(q.y).toBeCloseTo(dst[i].y, 6);
    });
  });
});

describe("assembleQty", () => {
  const d = (digit: number, confidence = 0.99, split = false): ReadToken => ({ kind: "digit", digit, confidence, split });
  const dot = (area = 40): ReadToken => ({ kind: "dot", area });
  it("reads whole numbers and decimals", () => {
    expect(assembleQty([d(5), d(0), d(0), d(0)], false)).toMatchObject({ kind: "value", value: 5000 });
    expect(assembleQty([d(1), d(2), d(0), dot(), d(5)], true)).toMatchObject({ kind: "value", value: 120.5, reason: undefined });
  });
  it("ignores stray dots outside the number", () => {
    expect(assembleQty([dot(), d(8), d(0), dot()], false)).toMatchObject({ kind: "value", value: 80 });
  });
  it("sends unsure reads to review", () => {
    expect(assembleQty([d(7, 0.55), d(0)], false)).toMatchObject({ kind: "value", reason: "low_confidence" });
    expect(assembleQty([d(8, 0.99, true), d(0, 0.99, true)], false)).toMatchObject({ kind: "value", reason: "touching" });
    expect(assembleQty([d(1), d(2), dot(15), d(5)], true)).toMatchObject({ kind: "value", value: 12.5, reason: "decimal_point" });
    expect(assembleQty([d(5), d(0), dot(), d(0)], false)).toMatchObject({ kind: "value", value: 50, reason: "decimal_point" });
  });
  it("rejects impossible values instead of guessing", () => {
    expect(assembleQty([d(2), d(0), d(0), d(0), d(0)], false)).toMatchObject({ kind: "invalid", reason: "over_max" });
    expect(assembleQty([d(1), dot(), d(2), d(5), d(0)], true)).toMatchObject({ kind: "invalid", reason: "decimals" });
    expect(assembleQty([d(1), dot(), d(5)], false)).toMatchObject({ kind: "invalid", reason: "whole" });
    expect(assembleQty([d(1), dot(), d(5), dot(), d(2)], true)).toMatchObject({ kind: "invalid", reason: "format" });
    expect(assembleQty([d(0)], false)).toMatchObject({ kind: "invalid", reason: "zero" });
    expect(assembleQty([], true)).toEqual({ kind: "empty" });
  });
});

// ---------- synthetic photos ----------

type Stroke = { x0: number; y0: number; x1: number; y1: number }; // page mm, 0.5 mm pen

function renderPage(h: Homography, w: number, hgt: number, opts: { markers?: boolean; strokes?: Stroke[]; dots?: Pt[] } = {}): GrayImage {
  const { markers = true, strokes = [], dots = [] } = opts;
  const inv = homographyFrom4([{ x: 0, y: 0 }, { x: 210, y: 0 }, { x: 0, y: 297 }, { x: 210, y: 297 }].map((p) => applyH(h, p)),
    [{ x: 0, y: 0 }, { x: 210, y: 0 }, { x: 0, y: 297 }, { x: 210, y: 297 }]);
  const boxes: Rect[] = Array.from({ length: 10 }, (_, r) => qtyBox(r));
  const data = new Uint8Array(w * hgt);
  const segDist = (p: Pt, s: Stroke) => {
    const vx = s.x1 - s.x0, vy = s.y1 - s.y0;
    const t = Math.max(0, Math.min(1, ((p.x - s.x0) * vx + (p.y - s.y0) * vy) / (vx * vx + vy * vy || 1)));
    return Math.hypot(p.x - (s.x0 + t * vx), p.y - (s.y0 + t * vy));
  };
  for (let y = 0; y < hgt; y++)
    for (let x = 0; x < w; x++) {
      const p = applyH(inv, { x, y });
      let v = p.x < 0 || p.y < 0 || p.x > 210 || p.y > 297 ? 60 : 235;
      if (markers)
        for (const m of Object.values(MARKERS))
          if (Math.abs(p.x - m.x) <= MARKER_SIZE / 2 && Math.abs(p.y - m.y) <= MARKER_SIZE / 2) v = 20;
      if (p.x > QR.x && p.x < QR.x + QR.size && p.y > QR.y && p.y < QR.y + QR.size)
        v = (Math.floor((p.x - QR.x) / 1.1) + Math.floor((p.y - QR.y) / 1.1)) % 2 ? 25 : 235;
      for (const b of boxes) {
        const onX = p.x >= b.x - 0.2 && p.x <= b.x + b.w + 0.2;
        const onY = p.y >= b.y - 0.2 && p.y <= b.y + b.h + 0.2;
        const edge = Math.min(Math.abs(p.x - b.x), Math.abs(p.x - b.x - b.w), Math.abs(p.y - b.y), Math.abs(p.y - b.y - b.h));
        if (onX && onY && edge < 0.2) v = 70;
      }
      for (const s of strokes) if (segDist(p, s) < 0.3) v = 30;
      for (const d of dots) if (Math.hypot(p.x - d.x, p.y - d.y) < 0.55) v = 30;
      data[y * w + x] = v;
    }
  return { data, width: w, height: hgt };
}

function qrHit(h: Homography) {
  return {
    text: "",
    topLeft: applyH(h, { x: QR.x, y: QR.y }),
    topRight: applyH(h, { x: QR.x + QR.size, y: QR.y }),
    bottomLeft: applyH(h, { x: QR.x, y: QR.y + QR.size }),
    bottomRight: applyH(h, { x: QR.x + QR.size, y: QR.y + QR.size }),
  };
}

const pagePts = [MARKERS.tl, MARKERS.tr, MARKERS.bl, MARKERS.br];
const tilted = homographyFrom4(pagePts, [{ x: 170, y: 140 }, { x: 1080, y: 110 }, { x: 120, y: 1520 }, { x: 1150, y: 1480 }]);
const flat = homographyFrom4(pagePts, [{ x: 100, y: 100 }, { x: 1100, y: 100 }, { x: 100, y: 1583 }, { x: 1100, y: 1583 }]);

function maxErrPx(found: Homography, truth: Homography) {
  const probes: Pt[] = [{ x: 30, y: 70 }, { x: 180, y: 70 }, { x: 100, y: 150 }, { x: 30, y: 260 }, { x: 180, y: 260 }];
  return Math.max(...probes.map((p) => Math.hypot(applyH(found, p).x - applyH(truth, p).x, applyH(found, p).y - applyH(truth, p).y)));
}

describe("locating the page", () => {
  it("corner squares: recovers a skewed, perspective photo to within ~2 px", () => {
    const h = locatePage(renderPage(tilted, 1250, 1650), qrHit(tilted));
    expect(h).not.toBeNull();
    expect(maxErrPx(h!, tilted)).toBeLessThan(2.5);
  });

  it("corner squares: handles an upside-down photo (orientation from the QR code)", () => {
    const truth = homographyFrom4(pagePts, [{ x: 1100, y: 1500 }, { x: 150, y: 1530 }, { x: 1120, y: 120 }, { x: 160, y: 140 }]);
    const h = locatePage(renderPage(truth, 1250, 1650), qrHit(truth));
    expect(maxErrPx(h!, truth)).toBeLessThan(2.5);
  });

  it("no corner squares (printed without background graphics): QR fallback + box snap lands on every box", () => {
    const img = renderPage(flat, 1200, 1700, { markers: false });
    expect(locatePage(img, qrHit(flat))).toBeNull();
    // simulate an imprecise QR read: corners off by ~2 px
    const q = qrHit(flat);
    q.topRight = { x: q.topRight.x + 2, y: q.topRight.y - 2 };
    const h = locatePageFromQr(q)!;
    for (let r = 0; r < 10; r++) {
      const got = refineBox(img, h, qtyBox(r));
      expect(got).not.toBeNull();
      const truthCorner = applyH(flat, { x: qtyBox(r).x, y: qtyBox(r).y });
      const gotCorner = applyH(h, { x: got!.rect.x, y: got!.rect.y });
      // this synthetic page is 5.5 px/mm → within 0.8 mm (the reader samples a 1.6 mm margin around the box)
      expect(Math.hypot(truthCorner.x - gotCorner.x, truthCorner.y - gotCorner.y)).toBeLessThan(0.8 * 5.5);
    }
  });

  it("refineBox says 'not found' where there is no box", () => {
    const img = renderPage(flat, 1200, 1700);
    expect(refineBox(img, flat, { x: 40, y: 200, w: 52, h: 8.6 })).toBeNull();
  });
});

describe("segmenting the number inside one box", () => {
  const b = qtyBox(2);
  const top = b.y + 1.5, bot = b.y + b.h - 1.5;
  const one = (x: number): Stroke => ({ x0: x, y0: top, x1: x, y1: bot });

  it("empty box → no tokens (the border is not ink)", () => {
    const img = renderPage(flat, 1200, 1700);
    expect(segmentField(sampleField(img, flat, b)!)).toEqual([]);
  });

  it("separate strokes + decimal point → digit, digit, dot, digit in order", () => {
    const img = renderPage(flat, 1200, 1700, {
      strokes: [one(b.x + 6), one(b.x + 11), one(b.x + 19)],
      dots: [{ x: b.x + 15, y: bot - 0.3 }],
    });
    const t = segmentField(sampleField(img, flat, b)!);
    expect(t.map((x) => x.kind)).toEqual(["digit", "digit", "dot", "digit"]);
  });

  it("touching digits: one wide blob is offered both whole and split in two", () => {
    // two strokes joined at the bottom, as when a pen does not lift between digits
    const img = renderPage(flat, 1200, 1700, {
      strokes: [
        { x0: b.x + 6, y0: top, x1: b.x + 6, y1: bot },
        { x0: b.x + 6, y0: bot, x1: b.x + 13, y1: bot },
        { x0: b.x + 13, y0: top, x1: b.x + 13, y1: bot },
      ],
    });
    const t = segmentField(sampleField(img, flat, b)!);
    expect(t).toHaveLength(1);
    const blob = t[0];
    expect(blob.kind === "digit" && blob.splitAlt?.length).toBe(2);
    expect(blob.kind === "digit" && blob.splitAlt?.every((p) => p.split)).toBe(true);
  });

  it("writing that spills over the border is still captured", () => {
    const img = renderPage(flat, 1200, 1700, { strokes: [{ x0: b.x + 8, y0: top, x1: b.x + 8, y1: b.y + b.h + 1.2 }] });
    const t = segmentField(sampleField(img, flat, b)!);
    expect(t.filter((x) => x.kind === "digit")).toHaveLength(1);
  });
});
