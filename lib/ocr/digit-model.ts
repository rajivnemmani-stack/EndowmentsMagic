import { parseOnnx, type OnnxGraph } from "./onnx-lite";

/**
 * Handwritten-digit classifier: the ONNX Model Zoo MNIST CNN (mnist-12, MIT licence, 26 KB)
 * evaluated in plain TypeScript. Architecture (verified against the file at load):
 *   Conv 8×5×5 SAME → +b → ReLU → MaxPool 2 → Conv 16×5×5 SAME → +b → ReLU → MaxPool 3 → Dense 256→10
 * Input: 28×28 floats in [0,1], white digit on black, MNIST-style centred.
 */

export interface DigitPrediction {
  digit: number;
  /** softmax probability of the top class */
  confidence: number;
  probs: number[];
}

interface Weights {
  w1: Float32Array; // [8,1,5,5]
  b1: Float32Array; // [8]
  w2: Float32Array; // [16,8,5,5]
  b2: Float32Array; // [16]
  w3: Float32Array; // [256,10]
  b3: Float32Array; // [10]
}

function req(g: OnnxGraph, name: string, len: number): Float32Array {
  const t = g.initializers.get(name);
  if (!t || t.data.length !== len) throw new Error(`digit model: missing/odd weight ${name}`);
  return t.data;
}

export function loadDigitModel(bytes: Uint8Array): DigitModel {
  const g = parseOnnx(bytes);
  const ops = g.nodes.map((n) => n.opType).join(",");
  if (ops !== "Conv,Add,Relu,MaxPool,Conv,Add,Relu,MaxPool,Reshape,Reshape,MatMul,Add")
    throw new Error(`digit model: unexpected graph ${ops}`);
  return new DigitModel({
    w1: req(g, "Parameter5", 200),
    b1: req(g, "Parameter6", 8),
    w2: req(g, "Parameter87", 3200),
    b2: req(g, "Parameter88", 16),
    w3: req(g, "Parameter193", 2560),
    b3: req(g, "Parameter194", 10),
  });
}

/** Conv k×k, stride 1, SAME padding (k odd), plus bias and ReLU. */
function convReluSame(
  input: Float32Array,
  inC: number,
  size: number,
  w: Float32Array,
  b: Float32Array,
  outC: number,
  k: number,
): Float32Array {
  const pad = (k - 1) >> 1;
  const out = new Float32Array(outC * size * size);
  for (let oc = 0; oc < outC; oc++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let s = b[oc];
        for (let ic = 0; ic < inC; ic++) {
          const wBase = (oc * inC + ic) * k * k;
          const iBase = ic * size * size;
          for (let ky = 0; ky < k; ky++) {
            const iy = y + ky - pad;
            if (iy < 0 || iy >= size) continue;
            for (let kx = 0; kx < k; kx++) {
              const ix = x + kx - pad;
              if (ix < 0 || ix >= size) continue;
              s += input[iBase + iy * size + ix] * w[wBase + ky * k + kx];
            }
          }
        }
        out[(oc * size + y) * size + x] = s > 0 ? s : 0;
      }
    }
  }
  return out;
}

function maxPool(input: Float32Array, c: number, size: number, k: number): { out: Float32Array; size: number } {
  const os = Math.floor(size / k);
  const out = new Float32Array(c * os * os);
  for (let ch = 0; ch < c; ch++)
    for (let y = 0; y < os; y++)
      for (let x = 0; x < os; x++) {
        let m = -Infinity;
        for (let dy = 0; dy < k; dy++)
          for (let dx = 0; dx < k; dx++) {
            const v = input[(ch * size + y * k + dy) * size + x * k + dx];
            if (v > m) m = v;
          }
        out[(ch * os + y) * os + x] = m;
      }
  return { out, size: os };
}

export class DigitModel {
  constructor(private w: Weights) {}

  /** Raw logits for one 28×28 image. */
  logits(img: Float32Array): Float32Array {
    if (img.length !== 784) throw new Error("digit model expects 28×28 input");
    const { w } = this;
    const c1 = convReluSame(img, 1, 28, w.w1, w.b1, 8, 5);
    const p1 = maxPool(c1, 8, 28, 2); // 8×14×14
    const c2 = convReluSame(p1.out, 8, 14, w.w2, w.b2, 16, 5);
    const p2 = maxPool(c2, 16, 14, 3); // 16×4×4
    const out = new Float32Array(10);
    for (let j = 0; j < 10; j++) {
      let s = w.b3[j];
      for (let i = 0; i < 256; i++) s += p2.out[i] * w.w3[i * 10 + j];
      out[j] = s;
    }
    return out;
  }

  predict(img: Float32Array): DigitPrediction {
    const l = this.logits(img);
    const max = Math.max(...l);
    const exps = Array.from(l, (v) => Math.exp(v - max));
    const sum = exps.reduce((a, b) => a + b, 0);
    const probs = exps.map((e) => e / sum);
    let digit = 0;
    for (let i = 1; i < 10; i++) if (probs[i] > probs[digit]) digit = i;
    return { digit, confidence: probs[digit], probs };
  }
}

let cached: Promise<DigitModel> | null = null;
/** Browser: fetch the bundled model once. */
export function getDigitModel(url = "/models/digits.onnx"): Promise<DigitModel> {
  if (!cached) {
    cached = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`digit model fetch failed (${r.status})`);
        return r.arrayBuffer();
      })
      .then((b) => loadDigitModel(new Uint8Array(b)))
      .catch((e) => {
        cached = null;
        throw e;
      });
  }
  return cached;
}
