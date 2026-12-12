import { expect, test, type Browser, type Page } from "@playwright/test";
import { actAs } from "@/tests/e2e/helpers";

const rnd = () => Math.random().toString(36).slice(2, 8);

/**
 * A browser of its own for the new business's owner, with a real session. (Test setup: switched to
 * without the password, so repeated runs don't trip the sign-in rate limit; signing in itself is
 * tested below.)
 */
async function ownerPage(browser: Browser, baseURL: string, username: string): Promise<Page> {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const res = await page.request.post("/api/auth/switch", { data: { username } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return page;
}

test("platform: the operator creates a trading business, switches a module off for its owner, and suspends it", async ({ page, browser, baseURL }) => {
  const id = rnd();
  const name = `E2E Shop ${id}`;
  const username = `e2eown${id}`;
  await actAs(page, "admin");
  await page.goto("/platform");
  await page.getByTestId("biz-new").click();
  const f = page.getByTestId("biz-form");
  await f.locator('input[name="name"]').fill(name);
  await expect(f.getByTestId("plan-trade")).toBeChecked();
  await f.locator('input[name="ownerName"]').fill("Suresh");
  await f.locator('input[name="ownerUsername"]').fill(username);
  await f.locator('input[name="ownerEmail"]').fill(`${username}@example.com`);
  await f.locator('input[name="ownerPassword"]').fill("start1234");
  await f.getByTestId("biz-create").click();
  await expect(page.getByTestId("biz-done")).toContainText(`${name} is ready`);
  const detail = page.getByTestId("biz-detail");
  await expect(detail).toContainText("Suresh");
  await expect(detail.getByTestId("mod-billing")).toBeChecked();
  await expect(detail.getByTestId("mod-projections")).not.toBeChecked();

  // the owner signs in (temporary password → their own), and sees Purchases
  const owner = await ownerPage(browser, baseURL!, username);
  // a temporary password must be replaced before anything else
  expect((await owner.request.get("/api/purchases/receipts")).status()).toBe(403);
  expect((await owner.request.post("/api/auth/password", { data: { current: "start1234", next: "owner12345" } })).ok()).toBeTruthy();
  await owner.goto("/account");
  await expect(owner.getByTestId("nav-navGroupPurchases")).toBeVisible();
  expect((await owner.request.get("/api/purchases/receipts")).status()).toBe(200);

  // Purchases off: gone from the owner's menu, and its API refuses
  await detail.getByTestId("mod-row-purchases").click();
  await expect(page.getByTestId("biz-note")).toContainText("Purchases is off");
  await expect(detail.getByTestId("mod-purchases")).not.toBeChecked();
  await owner.reload();
  await expect(owner.getByTestId("org-name")).toHaveText(name);
  // only Money spent (the books) is left there, under its own name
  await expect(owner.getByTestId("nav-navGroupPurchases")).toHaveText("Money spent");
  await expect(owner.getByTestId("nav-navGroupPurchases")).toHaveAttribute("href", "/spent");
  expect((await owner.request.get("/api/purchases/receipts")).status()).toBe(403);
  // "Users and settings" can never be switched off
  await expect(detail.getByTestId("mod-admin")).toBeDisabled();

  // suspended: a notice on every screen, and nothing can be changed
  page.once("dialog", (d) => void d.accept());
  await detail.getByTestId("biz-suspend").click();
  await expect(detail.getByTestId("biz-suspended")).toBeVisible();
  await owner.reload();
  await expect(owner.getByTestId("suspended-banner")).toContainText(`${name} is suspended`);
  const write = await owner.request.post("/api/approvals/0/withdraw");
  expect(write.status()).toBe(403);
  expect((await write.json()).error).toBe("suspended");

  // the operator opens the business: switched into it, the banner shows, and the header can switch back
  await detail.getByTestId("biz-open").click();
  await expect(page.getByTestId("org-name")).toHaveText(name);
  await expect(page.getByTestId("suspended-banner")).toBeVisible();
  await page.getByTestId("entity-switcher").click();
  await expect(page.getByTestId("business-switcher")).toContainText("Sri Demo Devasthanam");
  await page.getByTestId("business-switcher").getByRole("menuitem", { name: "Sri Demo Devasthanam" }).click();
  await expect(page.getByTestId("org-name")).toHaveText("Sri Demo Devasthanam");
  await owner.context().close();
});

test("platform: someone who is not a platform operator can't open the console or its API", async ({ page }) => {
  await actAs(page, "clerk");
  await page.goto("/platform");
  await expect(page.getByTestId("no-access")).toBeVisible();
  await expect(page.getByTestId("biz-list")).toHaveCount(0);
  expect((await page.request.get("/api/platform/businesses")).status()).toBe(403);
  const create = await page.request.post("/api/platform/businesses", { data: { name: "Nope", plan: "trade", orgType: "retail", owner: { displayName: "X", username: "nopeowner", email: "x@example.com", access: "invite" } } });
  expect(create.status()).toBe(403);
  // an entity's own Administrator who is not platform staff is refused too
  await actAs(page, "trader");
  expect((await page.request.get("/api/platform/businesses")).status()).toBe(403);
});

test("sign-in by email: forgot password, the link (shown to operators while email is not set up), a new password", async ({ page, browser, baseURL }) => {
  const id = rnd();
  const username = `e2efgt${id}`;
  const email = `${username}@example.com`;
  await actAs(page, "admin");
  const made = await page.request.post("/api/platform/businesses", {
    data: { name: `E2E Forgot ${id}`, plan: "trade", orgType: "retail", owner: { displayName: "Lalitha", username, email, access: "invite" } },
  });
  expect(made.ok(), await made.text()).toBeTruthy();

  // a network address of its own: the per-address limits on sign-in and reset requests count per run
  const address = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, extraHTTPHeaders: { "x-forwarded-for": address } });
  const visitor = await ctx.newPage();
  await visitor.goto("/login");
  await visitor.getByTestId("forgot-link").click();
  await visitor.getByTestId("forgot-form").locator('input[name="email"]').fill(email);
  await visitor.getByRole("button", { name: "Send the link" }).click();
  await expect(visitor.getByTestId("forgot-sent")).toContainText(email);
  // the same answer for an address nobody has
  await visitor.goto("/forgot");
  await visitor.getByTestId("forgot-form").locator('input[name="email"]').fill(`nobody-${id}@example.com`);
  await visitor.getByRole("button", { name: "Send the link" }).click();
  await expect(visitor.getByTestId("forgot-sent")).toBeVisible();

  // the operator finds the recorded email (and the invitation sent when the business was made)
  await page.goto("/messages?tab=signin");
  const mails = page.getByTestId(`mail-${email}`);
  await expect(async () => {
    await page.reload();
    await expect(mails.filter({ hasText: "Reset your password" })).toHaveCount(1, { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(mails.filter({ hasText: "invited" })).toHaveCount(1);
  await expect(page.getByTestId(`mail-nobody-${id}@example.com`)).toHaveCount(0);
  const link = (await mails.filter({ hasText: "Reset your password" }).getByTestId("mail-link").getAttribute("href"))!;
  expect(link).toMatch(/\/reset\?token=[\w-]{43}$/);

  await visitor.goto(link);
  const form = visitor.getByTestId("link-form");
  await expect(form).toContainText(username);
  await form.locator('input[name="password"]').fill("lalitha123");
  await form.locator('input[name="password2"]').fill("lalitha123");
  await form.getByTestId("link-save").click();
  await expect(visitor).not.toHaveURL(/\/reset/);
  expect((await (await visitor.request.get("/api/auth/me")).json()).me.username).toBe(username);
  // the link works once
  await visitor.goto(link);
  await expect(visitor.getByTestId("link-bad")).toContainText("expired or was already used");
  // and the new password signs in, also with the email
  await visitor.request.post("/api/auth/logout");
  expect((await visitor.request.post("/api/auth/login", { data: { username: email, password: "lalitha123" } })).ok()).toBeTruthy();
  await ctx.close();
});

test("platform: the operator opens a business to look around, then leaves it again", async ({ page }) => {
  await actAs(page, "admin");
  const list = async () => ((await (await page.request.get("/api/platform/businesses")).json()).businesses as { id: number; name: string }[]);
  const trade = (await list()).find((b) => b.name === "Sri Pooja Traders (demo)")!;
  const mine = async () => ((await (await page.request.get("/api/auth/me")).json()).me.tenants as { name: string }[]).map((t) => t.name);
  expect((await page.request.post(`/api/platform/businesses/${trade.id}/open`, { data: {} })).ok()).toBeTruthy();
  expect(await mine()).toContain(trade.name);

  // the trader's business has its own owner, so the operator may leave; back in the temple
  await page.goto("/platform");
  await page.getByTestId("biz-Sri Pooja Traders (demo)").click();
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("biz-leave").click();
  await expect(page.getByTestId("org-name")).toHaveText("Sri Demo Devasthanam");
  expect(await mine()).not.toContain(trade.name);
  // leaving again: not working there any more
  expect((await page.request.post(`/api/platform/businesses/${trade.id}/leave`, { data: {} })).status()).toBe(409);
});
