import { test } from "@playwright/test";
import { freshPeriod, photographFilledForm } from "@/tests/e2e/helpers";
const OUT = process.env.SHOTS_DIR;
test.skip(!OUT, "screenshots only when SHOTS_DIR is set");
test("screens", async ({ page, request }) => {
  const period = freshPeriod();
  const png = await photographFilledForm(page, period, { Laddu: "5000", Vada: "800", Pulihora: "120.50", Kesari: "35.25" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/projections?period=${period}`);
  await page.getByTestId("file-input").setInputFiles({ name: "s.png", mimeType: "image/png", buffer: png });
  await page.getByText(/Read 4 items/).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500); // let autosave (700 ms debounce) land
  // simulate one uncertain row so the review state is visible
  const { sheet, lines } = await (await request.get(`/api/sheets?period=${period}`)).json();
  lines[1].needsReview = true;
  await request.put(`/api/sheets/${sheet.id}/lines`, { data: { lines } });
  await page.reload();
  await page.getByTestId("sheet-photo").waitFor();
  await page.getByRole("combobox").fill("pon");
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/screen-en.png` });
  await page.getByRole("combobox").fill("");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "తెలుగు" }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/screen-te.png` });
  await page.getByRole("button", { name: "English" }).click();
  await page.goto(`/forms/${period}`);
  await page.locator(".form-page").first().waitFor();
  await page.screenshot({ path: `${OUT}/form.png`, fullPage: false });
  // grouped main menu, opened
  await page.goto("/dashboard");
  await page.getByTestId("nav-navGroupSetup").click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/menu-setup.png` });
});
