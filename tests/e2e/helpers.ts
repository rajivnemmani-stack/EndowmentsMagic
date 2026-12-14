import { readFileSync } from "node:fs";
import path from "node:path";
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";

/**
 * The app's status line (saved, taken out of stock...). Next's own dev badge is also role=status
 * ("Compiling...") while a page compiles, so a page-wide search must leave it out.
 */
export const appStatus = (page: Page) => page.locator('[role="status"]:not([data-indicator-status])');
import { addDays, todayIST } from "@/modules/platform/dates";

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
  // after the resize the page lays out again: measure only once fonts are in and the form holds still,
  // else the crop is taken from the old position and cuts off the corner squares
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForFunction(
    () =>
      new Promise<boolean>((done) => {
        const at = () => JSON.stringify((document.querySelector(".form-page") as HTMLElement).getBoundingClientRect());
        const first = at();
        requestAnimationFrame(() => requestAnimationFrame(() => done(at() === first)));
      }),
  );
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

async function ok(res: APIResponse) {
  if (!res.ok()) throw new Error(`${res.url()}: ${res.status()} ${await res.text()}`);
}

export interface Shop {
  tag: string;
  owner: string;
  /** the owner's WhatsApp number */
  phone: string;
  product: string;
  productId: number;
  customer: string;
  customerId: number;
  r: APIRequestContext;
}

/** A new trading business with one product (10 in stock at ₹20, sold at ₹30) and one customer. */
export async function newShop(page: Page): Promise<Shop> {
  // letters only, so a WhatsApp line like "15 Kumkum abcde" reads one way
  const tag = Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
  const owner = `dec${tag}`;
  const phone = `+9190${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const r = page.request;
  await actAs(page, "admin");
  const made = await r.post("/api/platform/businesses", { data: { name: `Decisions ${tag}`, nameLocal: null, plan: "trade", orgType: "retail", localLanguage: "te", owner: { displayName: "Vishwas", username: owner, email: `${owner}@example.com`, phone, access: "password", password: "first-pass-123" } } });
  await ok(made);
  await r.post("/api/auth/switch", { data: { username: owner } });
  await ok(await r.post("/api/auth/password", { data: { current: "first-pass-123", next: "second-pass-456" } }));
  const units = (await getJson(r, "/api/masters")).units as { id: number; code: string }[];
  const product = `Kumkum ${tag}`;
  const item = await r.post("/api/items", { data: { itemType: "finished_good", name: product, unitId: units.find((u) => u.code === "pcs")!.id, categoryId: null, purchasePrice: 20 } });
  await ok(item);
  const productId = ((await getJson(r, "/api/bills/setup")).products as { id: number; name: string }[]).find((p) => p.name === product)!.id;
  const today = todayIST();
  await ok(await r.post("/api/prices", { data: { effectiveFrom: today, groupId: null, note: null, prices: [{ itemId: productId, price: 30 }] } }));
  const opened = await r.post("/api/inventory/opening", { data: { date: addDays(today, -5), lines: [{ itemId: productId, qty: 10, unitCost: 20 }] } });
  await ok(opened);
  const customer = `Lakshmi Stores ${tag}`;
  await ok(await r.post("/api/clients", { data: { name: customer, creditDays: 30 } }));
  const customerId = ((await getJson(r, "/api/clients")).clients as { id: number; name: string }[]).find((c) => c.name === customer)!.id;
  return { tag, owner, phone, product, productId, customer, customerId, r };
}


/** Another product in the signed-in shop (sold by `unit`, at `price` from today); returns its id. */
export async function addProduct(r: APIRequestContext, name: string, unit: "pcs" | "doz", price: number): Promise<number> {
  const units = (await getJson(r, "/api/masters")).units as { id: number; code: string }[];
  await ok(await r.post("/api/items", { data: { itemType: "finished_good", name, unitId: units.find((u) => u.code === unit)!.id, categoryId: null } }));
  const id = ((await getJson(r, "/api/bills/setup")).products as { id: number; name: string }[]).find((p) => p.name === name)!.id;
  await ok(await r.post("/api/prices", { data: { effectiveFrom: todayIST(), groupId: null, note: null, prices: [{ itemId: id, price }] } }));
  return id;
}

/** A Staff login in the signed-in shop, ready to use (no password change asked). */
export async function addStaff(r: APIRequestContext, username: string): Promise<void> {
  const roles = (await getJson(r, "/api/users")).roles as { id: number; name: string }[];
  await ok(await r.post("/api/users", { data: { username, displayName: "Ravi", phone: null, email: null, roleId: roles.find((x) => x.name === "Staff")!.id, password: "staff-pass-123", mustChangePassword: false } }));
}

/** Sign in as someone else (the POC switch). */
export async function switchTo(r: APIRequestContext, username: string): Promise<void> {
  await ok(await r.post("/api/auth/switch", { data: { username } }));
}
