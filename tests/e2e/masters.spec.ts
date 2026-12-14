import { expect, test } from "@playwright/test";
import { appStatus, actAs, freshPeriod } from "@/tests/e2e/helpers";

test("item master: add, edit, reorder, deactivate — flows into projections and the printed form", async ({ page }) => {
  await actAs(page, "officer");
  const name = `Pongal ${Date.now() % 100000}`;
  await page.goto("/masters/finished-goods");
  await expect(page.getByTestId("items-table")).toContainText("Laddu");

  // add (form stays open for the next item)
  await page.getByTestId("new-item").click();
  const form = page.getByTestId("item-form");
  await form.locator('input[name="name"]').fill(name);
  await form.locator('input[name="nameLocal"]').fill("పొంగల్");
  await form.locator('select[name="unit"]').selectOption({ label: "kg — Kilograms" });
  await form.locator('input[name="code"]').fill(`p-${Date.now() % 100000}`);
  await form.getByRole("button", { name: "Save" }).click();
  // filter: in dev, Next's "Compiling…" indicator is a status too
  await expect(appStatus(page).filter({ hasText: "Saved:" })).toContainText(`Saved: ${name}`);
  const row = page.getByTestId(`item-row-${name}`);
  await expect(row).toContainText("పొంగల్");
  await expect(row).toContainText("kg");

  // duplicate name is refused with a clear message
  await form.locator('input[name="name"]').fill(name);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("alert")).toContainText(/already exists/);
  await form.getByRole("button", { name: "Cancel" }).click();

  // move it up one place
  const before = await page.locator("tbody tr").allTextContents();
  const idx = before.findIndex((t) => t.includes(name));
  await page.getByRole("button", { name: `Move up ${name}` }).click();
  await expect(page.locator("tbody tr").nth(idx - 1)).toContainText(name);

  // it is now selectable on the projection screen and printed on the form
  const period = freshPeriod();
  await page.goto(`/projections?period=${period}`);
  await page.getByRole("combobox").fill(name.slice(0, 9));
  await expect(page.getByRole("option", { name: new RegExp(name) })).toBeVisible();
  await page.goto(`/forms/${period}`);
  await expect(page.getByText(name).first()).toBeVisible();

  // deactivate → gone from new sheets, still listed (greyed) under "show inactive"
  await page.goto("/masters/finished-goods");
  await page.getByTestId(`item-row-${name}`).click();
  await form.locator('input[name="active"]').uncheck();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId(`item-row-${name}`)).toHaveCount(0);
  await page.getByLabel("Show inactive").check();
  await expect(page.getByTestId(`item-row-${name}`)).toContainText("Inactive");
  await page.goto(`/projections?period=${freshPeriod()}`);
  await page.getByRole("combobox").fill(name.slice(0, 9));
  await expect(page.getByRole("option", { name: new RegExp(name) })).toHaveCount(0);
});

test("an item used in a projection cannot be deleted, only deactivated", async ({ page, request }) => {
  const period = freshPeriod();
  const { sheet, items } = await (await request.get(`/api/sheets?period=${period}`)).json();
  const laddu = items.find((i: { name: string }) => i.name === "Laddu");
  await request.put(`/api/sheets/${sheet.id}/lines`, { data: { lines: [{ itemId: laddu.id, qty: 5, source: "manual", confidence: null, needsReview: false }] } });
  await page.goto("/masters/finished-goods");
  await page.getByTestId("item-row-Laddu").click();
  // no delete button; the form explains how to retire it instead
  await expect(page.getByTestId("delete-area")).toContainText(/can't be deleted — untick Active/);
  await expect(page.getByTestId("item-form").getByRole("button", { name: /Delete/ })).toHaveCount(0);
  // and the server refuses too
  expect((await request.delete(`/api/items/${laddu.id}`)).status()).toBe(409);
});

test("units: add a unit; decimals switch cannot be turned off once decimals are recorded", async ({ page, request }) => {
  await actAs(page, "officer");
  const code = `bx${Date.now() % 10000}`;
  await page.goto("/masters/units");
  const add = page.getByTestId("unit-new");
  await add.getByLabel("Code").fill(code);
  await add.getByLabel("Name (English)").fill("Boxes");
  await add.getByRole("button", { name: /New unit/ }).click();
  await expect(page.getByTestId(`unit-row-${code}`)).toBeVisible();

  // kg has 120.50-style values recorded → refuse switching it to whole numbers
  const period = freshPeriod();
  const { sheet, items } = await (await request.get(`/api/sheets?period=${period}`)).json();
  const kgItem = items.find((i: { unit: string }) => i.unit === "kg");
  await request.put(`/api/sheets/${sheet.id}/lines`, { data: { lines: [{ itemId: kgItem.id, qty: 1.5, source: "manual", confidence: null, needsReview: false }] } });
  const kg = page.getByTestId("unit-row-kg");
  await kg.getByRole("checkbox").first().uncheck();
  await kg.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("master-error")).toContainText(/Decimal quantities are already recorded/);
});

test("settings: business wording and name show up in the header", async ({ page }) => {
  await page.goto("/settings");
  const form = page.getByTestId("settings-form");
  const title = form.locator('input[name="titleEn"]');
  const old = await title.inputValue();
  await title.fill("Laddu Counter Forecast");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved");
  await page.goto(`/projections?period=${freshPeriod()}`);
  await expect(page.getByRole("banner")).toContainText("Laddu Counter Forecast");
  // restore
  await page.goto("/settings");
  await title.fill(old);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved");
});
