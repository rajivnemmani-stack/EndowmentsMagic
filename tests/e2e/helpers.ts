import { readFileSync } from "node:fs";
import path from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";

/** A fresh month per test run so leftover data never interferes. */
export function freshPeriod(): string {
  const year = 2100 + Math.floor(Math.random() * 800);
  const month = 1 + Math.floor(Math.random() * 12);
  return `${year}-${String(month).padStart(2, "0")}`;
}

/** Real pen strokes cropped from a filled form (tests/e2e/fixtures/handwriting). */
export function handwriting(...names: string[]): { images: string[] } {
  return {
    images: names.map(
      (n) => "data:image/jpeg;base64," + readFileSync(path.join(__dirname, "fixtures/handwriting", `${n}.jpg`)).toString("base64"),
    ),
  };
}

export interface PhotoOptions {
  /** tilt the page in 3-D like a hand-held phone photo */
  tilt?: boolean;
  /** printed with "Background graphics" off in older builds → no corner squares */
  hideMarkers?: boolean;
  /** crop to just the header + table (corner squares out of frame) */
  cropToTable?: boolean;
}

/**
 * Opens the printable form, writes quantities into the boxes, and returns a PNG "photo".
 * values: item English name → text in a handwriting font, or real handwritten digit images.
 */
export async function photographFilledForm(
  page: Page,
  period: string,
  values: Record<string, string | { images: string[] }>,
  opts: PhotoOptions = { tilt: true },
) {
  await page.goto(`/forms/${period}`);
  await page.locator(".form-page").first().waitFor();
  await page.waitForLoadState("networkidle"); // let React finish revealing the streamed form before we draw on it
  await page.evaluate(
    ({ values, opts }) => {
      const pageEl = document.querySelector(".form-page") as HTMLElement;
      const boxes = Array.from(pageEl.querySelectorAll<HTMLElement>(".box"));
      const rows = Array.from(pageEl.querySelectorAll<HTMLElement>(".abs.flex.border-b"));
      for (const [name, v] of Object.entries(values)) {
        const row = rows.find((r) => r.querySelector("span:nth-child(2)")?.textContent === name);
        if (!row) throw new Error(`row ${name} not found`);
        const top = row.getBoundingClientRect().top;
        const box = boxes.find((b) => Math.abs(b.getBoundingClientRect().top - top) < 30)!;
        const holder = document.createElement("div");
        holder.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;padding-left:3mm;gap:0.4mm;";
        if (typeof v === "string") {
          holder.textContent = v;
          holder.style.cssText +=
            "font-family:'Bradley Hand','Noteworthy','Comic Sans MS',cursive;font-size:6.5mm;color:#1a2a8a;font-weight:600;letter-spacing:0.8mm;";
        } else {
          for (const src of v.images) {
            const img = document.createElement("img");
            img.src = src;
            img.style.cssText = "height:7.4mm;mix-blend-mode:multiply;";
            holder.appendChild(img);
          }
        }
        box.appendChild(holder);
      }
      document.querySelector(".no-print")?.remove();
      document.body.style.background = "#5b5145";
      (document.querySelector(".print-root") as HTMLElement).style.background = "#5b5145";
      if (opts.hideMarkers) pageEl.querySelectorAll("svg rect").forEach((r) => r.remove());
      if (opts.tilt) {
        pageEl.style.transform = "perspective(1600px) rotateX(7deg) rotateY(-5deg) rotate(-3deg) scale(0.92)";
        pageEl.style.filter = "brightness(0.93) contrast(0.95)";
      }
    },
    { values, opts },
  );
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete));
  if (!(await page.locator(".form-page .abs > div[style*='inset']").count()) && Object.keys(values).length)
    throw new Error("form fill was wiped by a re-render");
  await page.setViewportSize({ width: 1000, height: 1250 });
  const box = (await page.locator(".form-page").first().boundingBox())!;
  if (opts.cropToTable) {
    // like the user's cropped scan: header + table only, page corners out of frame
    return page.screenshot({ clip: { x: box.x + 60, y: box.y + 60, width: box.width - 120, height: box.height * 0.55 }, scale: "device" });
  }
  return page.screenshot({
    clip: { x: Math.max(0, box.x - 60), y: Math.max(0, box.y - 40), width: box.width + 120, height: box.height + 80 },
    scale: "device",
  });
}

/**
 * Test as a seeded user (POC mode only). Changes made by the Executive Officer take effect at once;
 * anyone else's master changes wait for approval.
 */
export async function actAs(ctx: Page | APIRequestContext, username: "admin" | "officer" | "clerk" | "accountant" | "auditor" | "trader" | "shopstaff") {
  const request = "request" in ctx ? ctx.request : ctx;
  const res = await request.post("/api/auth/switch", { data: { username } });
  if (!res.ok()) throw new Error(`switch to ${username}: ${res.status()}`);
}

/**
 * GET for reading data between screen steps. A kept-alive connection the dev server closes just as
 * the next request goes out shows up as ECONNRESET (nothing reached the app); a read is safe to
 * send again, so it is retried once for that error only.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- like Response.json(): the caller knows the shape
export async function getJson<T = any>(ctx: APIRequestContext, url: string): Promise<T> {
  try {
    return (await (await ctx.get(url)).json()) as T;
  } catch (e) {
    if (!String(e).includes("ECONNRESET")) throw e;
    return (await (await ctx.get(url)).json()) as T;
  }
}
