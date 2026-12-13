import { expect, test } from "@playwright/test";
import { actAs } from "@/tests/e2e/helpers";

test("maker → Executive Officer: a clerk's master change waits, the EO sees it in the bell and approves it", async ({ browser, page }) => {
  const code = `ap${Math.random().toString(36).slice(2, 8)}`;
  const shelf = `Approval test shelf ${code}`;

  // the clerk adds a storage place on the screen → "sent for approval", nothing changes yet
  const clerkCtx = await browser.newContext();
  const clerk = await clerkCtx.newPage();
  await actAs(clerk, "clerk");
  await clerk.goto("/masters/storage");
  const add = clerk.getByTestId("storage-new");
  await add.getByLabel("Code").fill(code);
  await add.getByLabel("Name", { exact: true }).fill(shelf);
  await add.getByRole("button", { name: "+ Add" }).click();
  await expect(clerk.getByTestId("ap-toast")).toContainText("Sent to the Executive Officer for approval");
  await expect(clerk.getByTestId(`storage-row-${code.toUpperCase()}`)).toHaveCount(0);

  // the EO is notified and approves, seeing what will change and the flow so far
  await actAs(page, "officer");
  await page.goto("/dashboard");
  await expect(page.getByTestId("ap-badge")).toBeVisible();
  await page.getByTestId("ap-bell").click();
  await page.getByRole("menuitem", { name: new RegExp(`New storage place: ${shelf}`) }).click();
  const card = page.getByTestId("ap-request").filter({ hasText: shelf });
  await expect(card.getByTestId("ap-changes")).toContainText(code.toUpperCase());
  await expect(card.getByTestId("ap-flow")).toContainText("Requested by Data Entry Clerk");
  await card.getByTestId("ap-approve").click();
  await expect(card).toHaveCount(0); // gone from "Waiting for me"

  // it took effect, and the clerk sees the decision with the full flow
  await clerk.goto("/masters/storage");
  await expect(clerk.getByTestId(`storage-row-${code.toUpperCase()}`)).toBeVisible();
  await clerk.goto("/approvals?box=mine");
  const mine = clerk.getByTestId("ap-request").filter({ hasText: shelf });
  await expect(mine.getByTestId("ap-status")).toContainText("Approved");
  await mine.click();
  await expect(mine.getByTestId("ap-flow")).toContainText("Approved by Executive Officer");
  await clerkCtx.close();
});

test("rules: rejection needs a note, nobody approves their own change, the EO's own changes apply at once", async ({ playwright, baseURL }) => {
  const clerk = await playwright.request.newContext({ baseURL });
  const eo = await playwright.request.newContext({ baseURL });
  await actAs(clerk, "clerk");
  await actAs(eo, "officer");
  const code = `rj${Math.random().toString(36).slice(2, 8)}`;
  const unit = { code, name: "Reject test", allowDecimal: false };

  const asked = await clerk.post("/api/units", { data: unit });
  expect(asked.status()).toBe(202);
  const { requestId } = await asked.json();
  expect((await clerk.post("/api/units", { data: unit })).status()).toBe(409); // one open request per record
  expect((await clerk.post(`/api/approvals/${requestId}/decide`, { data: { approve: true } })).status()).toBe(403);
  expect((await eo.post(`/api/approvals/${requestId}/decide`, { data: { approve: false } })).status()).toBe(400);
  const rejected = await (await eo.post(`/api/approvals/${requestId}/decide`, { data: { approve: false, note: "We already have this" } })).json();
  expect(rejected.request.status).toBe("rejected");
  expect(rejected.request.events.map((e: { step: string }) => e.step)).toEqual(["submitted", "rejected"]);

  // the EO's own change: applied at once, still on record
  const own = await eo.post("/api/units", { data: { ...unit, code: `${code}e` } });
  expect(own.status()).toBe(200);
  const all = await (await eo.get("/api/approvals?box=all&status=approved")).json();
  // other tests approve things at the same time, so look for this one rather than the newest
  expect(all.requests.map((r: { title: string }) => r.title)).toContain(`New unit: ${code}e`);

  // the Administrator is a super user: own changes apply at once too
  const admin = await playwright.request.newContext({ baseURL });
  await actAs(admin, "admin");
  expect((await admin.post("/api/units", { data: { ...unit, code: `${code}a` } })).status()).toBe(200);
  await admin.dispose();
  await clerk.dispose();
  await eo.dispose();
});
