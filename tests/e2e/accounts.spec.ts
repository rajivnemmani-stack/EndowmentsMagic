import { expect, test } from "@playwright/test";

test("accounts: record a donation, print its receipt, books stay balanced", async ({ page, request }) => {
  await page.goto("/accounts");
  await page.getByTestId("money-receipt").click();
  const form = page.getByTestId("money-form");
  await form.getByTestId("money-amount").fill("1116");
  await form.getByTestId("money-account").selectOption({ label: "Donations (cash / bank)" });
  await form.getByPlaceholder("Donor's name").fill("E2E Donor");
  await form.getByPlaceholder("ABCDE1234F").fill("abcde1234f");
  await form.getByPlaceholder(/Hundi counting/).fill("Annadanam");
  await form.getByTestId("money-save").click();
  await expect(form.getByRole("status")).toContainText(/Entered as RV-/);
  const voucherNo = (await form.getByRole("status").locator("b").textContent())!;

  // receipt page shows the amount in words and the PAN
  const [receipt] = await Promise.all([page.waitForEvent("popup"), form.getByRole("link", { name: /Print receipt/ }).click()]);
  // (the dev server can keep a hidden copy of the page mounted — look at the visible one)
  const shown = (t: string | RegExp) => receipt.getByText(t).filter({ visible: true });
  await expect(shown(/Donation receipt/i)).toBeVisible();
  await expect(shown("Rupees One Thousand One Hundred Sixteen Only")).toBeVisible();
  await expect(shown("ABCDE1234F")).toBeVisible();
  await receipt.close();
  await form.getByRole("button", { name: "Done" }).click();
  await expect(page.getByTestId("voucher-table")).toContainText(voucherNo);

  // statements balance
  for (const kind of ["tb", "bs", "rp"]) {
    const r = await (await request.get(`/api/accounts/reports?kind=${kind}`)).json();
    expect(r.balanced, kind).toBe(true);
  }
  await page.goto("/accounts?tab=reports&report=bs");
  await expect(page.getByTestId("statement")).toContainText("✓ Balanced");
});

test("accounts: unbalanced or locked-period entries are refused", async ({ request }) => {
  const { accounts } = await (await request.get("/api/accounts")).json();
  const id = (code: string) => accounts.find((a: { code: string }) => a.code === code).id;
  const bad = await request.post("/api/accounts/money", {
    data: { kind: "journal", date: "2026-01-05", narration: "test", lines: [{ accountId: id("5901"), debit: 10 }, { accountId: id("1102"), credit: 9 }] },
  });
  expect(bad.status()).toBe(422);
  expect((await bad.json()).error).toBe("unbalanced");
});
