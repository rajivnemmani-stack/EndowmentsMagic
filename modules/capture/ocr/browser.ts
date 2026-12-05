"use client";
import jsQR from "jsqr";
import type { ItemDTO } from "@/modules/catalog/client";
import { getDigitModel } from "./digit-model";
import { readForm, type FormReadResult, type GrayImage, type QrHit } from "./form-reader";

/** Max long side kept from the photo (enough for 8 px/mm sampling on a full A4 page). */
const MAX_SIDE = 2600;

export interface LoadedPhoto {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

/** Decodes a photo (respecting EXIF rotation) into a canvas no larger than MAX_SIDE. */
export async function loadPhoto(file: Blob): Promise<LoadedPhoto> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const f = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const width = Math.round(bmp.width * f);
  const height = Math.round(bmp.height * f);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, width, height);
  bmp.close();
  return { canvas, width, height };
}

export function photoToJpeg(photo: LoadedPhoto, quality = 0.85): Promise<Blob> {
  return new Promise((res, rej) =>
    photo.canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", quality),
  );
}

export function photoToDataUrl(photo: LoadedPhoto, maxSide = 1800, quality = 0.85): string {
  const f = Math.min(1, maxSide / Math.max(photo.width, photo.height));
  if (f === 1) return photo.canvas.toDataURL("image/jpeg", quality);
  const c = document.createElement("canvas");
  c.width = Math.round(photo.width * f);
  c.height = Math.round(photo.height * f);
  c.getContext("2d")!.drawImage(photo.canvas, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

function toGray(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4)
    data[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000;
  return { data, width, height };
}

/** jsQR at a couple of resolutions (it is both faster and often more reliable when smaller). */
function findQr(photo: LoadedPhoto): QrHit | null {
  for (const side of [1400, 2000, Math.max(photo.width, photo.height)]) {
    const f = Math.min(1, side / Math.max(photo.width, photo.height));
    const w = Math.round(photo.width * f);
    const h = Math.round(photo.height * f);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(photo.canvas, 0, 0, w, h);
    const res = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
    if (res?.data) {
      const s = (p: { x: number; y: number }) => ({ x: p.x / f, y: p.y / f });
      const l = res.location;
      return {
        text: res.data,
        topLeft: s(l.topLeftCorner),
        topRight: s(l.topRightCorner),
        bottomLeft: s(l.bottomLeftCorner),
        bottomRight: s(l.bottomRightCorner),
      };
    }
    if (f === 1) break;
  }
  return null;
}

type BrowserReadResult = FormReadResult | { ok: false; error: "no_qr" };

/** Printed-form path: entirely in the browser, nothing leaves the machine. */
export async function readPrintedForm(photo: LoadedPhoto, items: ItemDTO[]): Promise<BrowserReadResult> {
  const qr = findQr(photo);
  if (!qr) return { ok: false, error: "no_qr" };
  const ctx = photo.canvas.getContext("2d", { willReadFrequently: true })!;
  const gray = toGray(ctx.getImageData(0, 0, photo.width, photo.height).data, photo.width, photo.height);
  const model = await getDigitModel();
  return readForm(gray, qr, items, model);
}
