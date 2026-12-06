import { expect, test } from "@playwright/test";
import { actAs } from "@/tests/e2e/helpers";

test("payments: a client's bill is tracked by due date, received in part, and its balance and due life shown", async ({ page }) => {
  const client = `E2E Client ${Math.random().toString(36).slice(2, 7)}`;
  await actAs(page, "officer");
  await page.goto("/payments?tab=clients");
  await page.getByTestId("client-new").click();
  const cf = page.getByTestId("client-form");
  await cf.locator('input[name="name"]').fill(client);
  await cf.locator('input[name="creditDays"]').fill("20");
  await cf.getByTestId("client-save").click();
  await expect(page.getByTestId(`client-row-${client}`)).toContainText("20 days");

  await page.getByTestId("pay-tab-receive").click();
  await page.getByTestId("due-new").click();
  const f = page.getByTestId("due-form");
  await f.locator('select[name="party"]').selectOption({ label: client });
  await f.locator('input[name="description"]').fill("Laddus for a wedding");
  await f.locator('input[name="amount"]').fill("10000");
  await f.getByTestId("due-save").click();

  const detail = page.getByTestId("due-detail");
  await expect(detail).toContainText(client);
  await expect(detail).toContainText("20-day term");
  await expect(detail).toContainText(/days? left/);
  await detail.locator('input[name="settleAmount"]').fill("4000");
  await detail.getByTestId("settle-save").click();
  await expect(detail.getByTestId("due-balance")).toHaveText("₹6,000.00");
  await expect(detail).toContainText("Received so far");
  await expect(page.getByTestId("dues-table")).toContainText("Part paid");

  // the dashboard shows the client with its outstanding balance, and links back to its dues
  await page.getByTestId("pay-tab-dashboard").click();
  const row = page.getByTestId("dash-parties-receive").getByRole("row", { name: new RegExp(client) });
  await expect(row).toContainText("₹6,000.00");
  await expect(page.getByTestId("dash-receive")).toBeVisible();
  await row.getByRole("link", { name: client }).click();
  await expect(page.getByTestId("dues-table").locator("tbody tr")).toHaveCount(1);

  // the rest comes in: nothing left open, so runs don't pile up on the dashboard (it lists the top 10)
  await page.getByTestId("dues-table").locator("tbody tr").first().click();
  await detail.locator('input[name="settleAmount"]').fill("6000");
  await detail.getByTestId("settle-save").click();
  await expect(detail.getByTestId("due-balance")).toHaveText("₹0.00");
});

test("access by module: the admin gives a user group view-only access to a module", async ({ page }) => {
  await actAs(page, "admin");
  await page.goto("/users?tab=access");
  const cell = page.getByTestId("access-clerk-Payments");
  await expect(cell).toBeVisible();
  if ((await cell.inputValue()) !== "none") {
    // left over from an interrupted run
    await cell.selectOption("none");
    await page.getByTestId("access-save").click();
    await expect(page.getByTestId("access-matrix").getByRole("status")).toContainText("Saved 1 group");
  }
  await page.getByTestId("access-pick-clerk").check();
  await page.getByLabel("Module").selectOption("Payments");
  await page.getByLabel("Access").selectOption("view");
  await page.getByTestId("access-apply").click();
  await expect(cell).toHaveValue("view");
  await page.getByTestId("access-save").click();
  await expect(page.getByTestId("access-matrix").getByRole("status")).toContainText("Saved 1 group");

  // the clerk now sees Payments, but can't record anything
  const clerk = await page.context().browser()!.newContext();
  const cp = await clerk.newPage();
  await actAs(cp, "clerk");
  expect((await cp.request.get("/api/payments?direction=receive")).status()).toBe(200);
  expect((await cp.request.post("/api/payments", { data: {} })).status()).toBe(403);
  await clerk.close();

  // put it back
  await page.getByTestId("access-clerk-Payments").selectOption("none");
  await page.getByTestId("access-save").click();
  await expect(page.getByTestId("access-matrix").getByRole("status")).toContainText("Saved 1 group");
});
