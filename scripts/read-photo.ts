/**
 * Run the printed-form reader on a PNG from the command line (debugging real sheets).
 *   npx tsx scripts/read-photo.ts photo.png          (convert JPGs first: sips -s format png a.jpg --out a.png)
 */
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import jsQR from "jsqr";
import { DEMO_ITEMS } from "../db/seed-data";
import { decodeFormQr, qtyBox } from "../lib/form-layout";
import { loadDigitModel } from "../lib/ocr/digit-model";
import { locatePage, locatePageFromQr, readForm, refineBox, sampleField, segmentField, type GrayImage } from "../lib/ocr/form-reader";

function decodePng(buf: Buffer) {
  let pos = 8, w = 0, h = 0, ct = 0, bd = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8), data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
    if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  if (bd !== 8 || ![2, 6].includes(ct)) throw new Error("only 8-bit RGB/RGBA PNG supported");
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8ClampedArray(w * h * 4), prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x], a = x >= bpp ? cur[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      cur[x] = (v + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) out[(y * w + x) * 4 + k] = k < 3 ? cur[x * bpp + k] : bpp === 4 ? cur[x * bpp + 3] : 255;
    prev.set(cur);
  }
  return { rgba: out, w, h };
}

const { rgba, w, h } = decodePng(readFileSync(process.argv[2]));
const qrRes = jsQR(rgba, w, h);
if (!qrRes) { console.log("no QR"); process.exit(1); }
const L = qrRes.location;
const qr = { text: qrRes.data, topLeft: L.topLeftCorner, topRight: L.topRightCorner, bottomLeft: L.bottomLeftCorner, bottomRight: L.bottomRightCorner };
const gray: GrayImage = { data: new Uint8Array(w * h).map((_, i) => (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000), width: w, height: h };
const info = decodeFormQr(qr.text);
console.log("QR:", qr.text, "markers:", !!locatePage(gray, qr));
const model = loadDigitModel(new Uint8Array(readFileSync("public/models/digits.onnx")));
const items = DEMO_ITEMS.map((it, i) => ({
  id: i + 1, code: null, name: it.name, nameLocal: it.nameLocal, categoryId: null, unitId: 0,
  unit: it.unit, allowDecimal: it.unit !== "pcs", active: true, sortOrder: i,
  itemType: "finished_good" as const, shelfLifeDays: null, storageId: null,
}));
const hh = locatePage(gray, qr) ?? locatePageFromQr(qr)!;
info?.itemIds.forEach((id, r) => {
  const box = refineBox(gray, hh, qtyBox(r));
  const f = box && sampleField(gray, hh, box.rect);
  const toks = f ? segmentField(f) : [];
  console.log(`row ${r} item ${id}: box ${box ? `Δ(${(box.rect.x - qtyBox(r).x).toFixed(2)},${(box.rect.y - qtyBox(r).y).toFixed(2)}) c=${box.contrast.toFixed(0)}` : "NOT FOUND"} tokens=${toks.map((t) => (t.kind === "dot" ? "." : t.split ? "D*" : "D")).join("")}`);
});
// ids in the QR are real DB ids; map unknown ones onto demo items by position for a dry run
const res = readForm(gray, qr, info ? info.itemIds.map((id, i) => ({ ...items[i % items.length], id })) : items, model);
console.log(JSON.stringify(res.ok ? { method: res.method, rows: res.rows, issues: res.issues } : res, null, 1));
