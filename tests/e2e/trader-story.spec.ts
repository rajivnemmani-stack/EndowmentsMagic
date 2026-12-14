import { expect, test, type Page } from "@playwright/test";
import { addDays, todayIST } from "@/modules/platform/dates";
import { appStatus, actAs, getJson } from "@/tests/e2e/helpers";

/**
 * His real story, in order, on a brand-new shop, through the screens: the 20 cases the owner
 * walks through before handing the app to the trader. Set SHOTS=<dir> to keep a screenshot of
 * every step (used for his guide).
 */

const SHOTS = process.env.SHOTS;
let n = 0;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await expect(page.locator(".animate-pulse")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
}

test("trader story: products in sizes, the past, his bill, part payment, profit, and the 12 ways to break it", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const tag = Math.random().toString(36).slice(2, 7);
  const today = todayIST();
  // his bill is from last week, but inside this month, so this month's profit holds all of it
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastWeek = addDays(today, -7) < monthStart ? monthStart : addDays(today, -7);
  const twoWeeks = addDays(lastWeek, -7);
  const owner = `story${tag}`;
  const shop = "Sai Pooja Stores";
  const ROSE = "Rose water 500 ml";
  const G100 = "Gangajal 100 ml";
  const G500 = "Gangajal 500 ml";

  // a new trading business; its owner signs in and picks a password
  await actAs(page, "admin");
  const made = await page.request.post("/api/platform/businesses", { data: { name: `Vishwas Traders ${tag}`, nameLocal: null, plan: "trade", orgType: "retail", localLanguage: "te", owner: { displayName: "Vishwas", username: owner, email: `${owner}@example.com`, phone: null, access: "password", password: "first-pass-123" } } });
  expect(made.ok(), await made.text()).toBeTruthy();
  await page.request.post("/api/auth/switch", { data: { username: owner } });
  expect((await page.request.post("/api/auth/password", { data: { current: "first-pass-123", next: "second-pass-456" } })).ok()).toBeTruthy();
  const r = page.request;
  const products = async () => (await getJson(r, "/api/bills/setup")).products as { id: number; name: string; onHand: number }[];
  const onHand = async (name: string) => (await products()).find((p) => p.name === name)!.onHand;
  const month = today.slice(0, 7);
  const profit = async () => {
    const rows: { line: string; amount: number }[] = (await getJson(r, `/api/reports/trade-profit?kind=month&period=${month}`)).rows;
    const v = (l: string) => {
    const row = rows.find((x) => x.line === l);
    expect(row, `the "${l}" line`).toBeDefined();
    return row!.amount;
  };
    return { sales: v("Sales"), cost: v("Cost of the goods sold") };
  };
  const sheet = page.getByTestId("customer-sheet");
  const nb = page.getByTestId("new-bill");
  const bill = page.getByTestId("bill-sheet");
  /** Open a new bill for a customer from the bills list and add [item, qty]s. */
  async function newBill(customer: string, items: [string, string][]) {
    await page.goto("/bills?tab=bills");
    await page.getByTestId("bills-new").click();
    await page.getByTestId("customer-picker").locator('input[type="search"]').fill(customer);
    await page.getByTestId("customer-picker").getByRole("button", { name: new RegExp(customer) }).click();
    for (const [name, qty] of items) {
      const picker = nb.getByTestId("product-picker");
      await expect(picker.or(nb.getByTestId("bill-add-item"))).toBeVisible();
      if (!(await picker.isVisible())) await nb.getByTestId("bill-add-item").click();
      await nb.getByTestId(`pick-${name}`).click();
      await nb.getByTestId(`line-${name}`).locator('input[name="qty"]').fill(qty);
    }
  }
  async function dateBill(day: string) {
    const rates = page.waitForResponse((res) => res.url().includes("/api/bills/rates") && res.url().includes(`date=${day}`));
    await nb.locator('input[name="billDate"]').fill(day);
    await rates;
  }
  const rate = (name: string) => nb.getByTestId(`line-${name}`).locator('input[name="rate"]');

  await test.step("1. products: Rose water 500 ml; Gangajal 100 ml by the dozen and 500 ml by the piece", async () => {
    await page.goto("/masters/finished-goods");
    const form = page.getByTestId("item-form");
    const size = (i: number) => form.getByTestId("size-row").nth(i);
    await page.getByTestId("new-item").click();
    await form.locator('input[name="name"]').fill("Rose water");
    await size(0).locator('input[name="size"]').fill("500");
    await size(0).locator('select[name="soldBy"]').selectOption({ label: "Pieces" });
    await size(0).locator('input[name="price"]').fill("30");
    await size(0).locator('input[name="cost"]').fill("20");
    await shot(page, "product-rose-water");
    await form.getByTestId("item-save").click();
    await expect(page.getByTestId("product-row-Rose water")).toBeVisible();

    await page.getByTestId("new-item").click();
    await form.locator('input[name="name"]').fill("Gangajal");
    await size(0).locator('input[name="size"]').fill("100");
    await size(0).locator('select[name="soldBy"]').selectOption({ label: "Dozens" });
    await size(0).locator('input[name="price"]').fill("84");
    await size(0).locator('input[name="cost"]').fill("60");
    await form.getByTestId("size-add").click();
    await size(1).locator('input[name="size"]').fill("500");
    await size(1).locator('select[name="soldBy"]').selectOption({ label: "Pieces" });
    await size(1).locator('input[name="price"]').fill("35");
    await size(1).locator('input[name="cost"]').fill("25");
    await shot(page, "product-gangajal-two-sizes");
    await form.getByTestId("item-save").click();
    await expect(page.getByTestId("product-row-Gangajal").getByTestId("product-sizes")).toHaveText(/100 ml · doz · ₹84\s*500 ml · pcs · ₹35/);
    await shot(page, "products-list");
  });

  await test.step("2. opening stock two weeks ago: 1000 Rose water at 20, 1000 dozen Gangajal 100 ml at 60", async () => {
    await page.goto("/inventory");
    await page.getByTestId("btn-opening").click();
    const of = page.getByTestId("opening-form");
    await of.locator('input[name="date"]').fill(twoWeeks);
    for (const [name, qty, cost] of [[ROSE, "1000", "20"], [G100, "1000", "60"]]) {
      const row = of.getByTestId(`opening-row-${name}`);
      await row.locator('input[name^="qty-"]').fill(qty);
      // the cost price from the product is already there
      await expect(row.locator('input[name^="cost-"]')).toHaveValue(cost);
    }
    await shot(page, "opening-stock-filled");
    await of.getByTestId("opening-save").click();
    await expect(page.getByText("Opening stock added: 2 products, worth ₹80,000 at cost.")).toBeVisible();
    await shot(page, "opening-stock-added");
  });

  await test.step("3-4. the customer, and the ₹320 he owed from before the app", async () => {
    await page.goto("/bills?tab=customers");
    await page.getByTestId("customer-new").click();
    const cf = page.getByTestId("client-form");
    await cf.locator('input[name="name"]').fill(shop);
    await cf.getByTestId("client-save").click();
    await expect(sheet).toContainText(shop);
    await sheet.getByTestId("customer-old").click();
    const ob = sheet.getByTestId("old-balance-form");
    await ob.locator('input[name="amount"]').fill("320");
    await ob.locator('input[name="asOn"]').fill(twoWeeks);
    await ob.locator('input[name="note"]').fill("last order");
    await ob.getByTestId("old-balance-save").click();
    await expect(sheet.getByTestId("customer-balance")).toHaveText("₹320");
    await expect(sheet.getByTestId("open-old")).toContainText("Old balance");
    await shot(page, "customer-old-balance");
  });

  await test.step("5. his bill from last week: 24 Rose water and 10 dozen Gangajal; ₹1,560, he owes ₹1,880", async () => {
    await newBill(shop, [[ROSE, "24"], [G100, "10"]]);
    await dateBill(lastWeek);
    await expect(rate(ROSE)).toHaveValue("30");
    await expect(rate(G100)).toHaveValue("84");
    await expect(nb.getByTestId("bill-total")).toHaveText("₹1,560");
    await shot(page, "bill-last-week");
    await nb.getByTestId("bill-save").click();
    await expect(bill.getByTestId("bill-balance")).toHaveText("₹1,560");
    await page.evaluate(() => { (window as unknown as { open: (u: string) => void }).open = (u: string) => { (window as unknown as { sent: string }).sent = u; }; });
    await bill.getByTestId("bill-whatsapp").click();
    const sent = decodeURIComponent(await page.evaluate(() => (window as unknown as { sent: string }).sent));
    expect(sent).toContain(`${ROSE} 30*24=720`);
    expect(sent).toContain(`${G100} 84*10=840`);
    expect(sent).toContain("320 + 1560 = 1880 rs");
    await shot(page, "bill-saved");
    expect(await onHand(ROSE)).toBe(976);
    expect(await onHand(G100)).toBe(990);
  });

  await test.step("6. he pays ₹1,000: the old ₹320 first, then ₹680 of the bill; he owes ₹880", async () => {
    await page.goto("/bills?tab=customers");
    await page.getByTestId(`customer-row-${shop}`).click();
    await sheet.getByTestId("customer-money").click();
    const rm = page.getByTestId("receive-money");
    await rm.locator('input[name="receiveAmount"]').fill("1000");
    await expect(rm.getByTestId("receive-bills")).toContainText("+₹320");
    await expect(rm.getByTestId("receive-bills")).toContainText("+₹680");
    await shot(page, "receive-1000");
    await rm.getByTestId("receive-save").click();
    await expect(rm.getByRole("status")).toContainText("Old balance ₹320");
    await rm.getByRole("button", { name: "Close" }).click();
    await expect(sheet.getByTestId("customer-balance")).toHaveText("₹880");
    await expect(sheet.getByTestId("open-old")).toHaveCount(0);
    await shot(page, "customer-after-payment");
  });

  await test.step("7. profit ₹480: sales ₹1,560 less ₹1,080 the goods cost; the old balance and opening stock are not sales", async () => {
    expect(await profit()).toEqual({ sales: 1560, cost: -1080 });
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: /^Profit/ })).toBeVisible();
    await shot(page, "profit-report");
    await page.goto("/inventory");
    await expect(page.getByTestId(`stock-row-${ROSE}`).getByTestId("on-hand")).toContainText("976");
    await expect(page.getByTestId(`stock-row-${G100}`).getByTestId("on-hand")).toContainText("990");
    await shot(page, "stock-after-bill");
  });

  await test.step("8. a bill from before his stock existed is refused, saying to add opening stock for that day", async () => {
    await newBill(shop, [[ROSE, "2"]]);
    await dateBill(addDays(twoWeeks, -7));
    await nb.getByTestId("bill-save").click();
    await expect(nb).toContainText(`No ${ROSE} in stock on`);
    await expect(nb).toContainText("add it under Stock → Opening stock");
    await shot(page, "refused-before-stock");
  });

  await test.step("9. more than he has: 2000 Rose water; it warns only 976 are there, and he can still save if he has them", async () => {
    await newBill(shop, [[ROSE, "2000"]]);
    await nb.getByTestId("bill-save").click();
    await expect(nb.getByTestId("bill-short")).toContainText(`Only 976 pcs of ${ROSE} in stock (the bill has 2,000).`);
    await expect(nb.getByTestId("bill-save-anyway")).toBeVisible();
    await shot(page, "warned-too-many");
  });

  await test.step("10. a size with none left can't be billed", async () => {
    await newBill(shop, []);
    await expect(nb.getByTestId("product-picker").or(nb.getByTestId("bill-add-item"))).toBeVisible();
    if (!(await nb.getByTestId("product-picker").isVisible())) await nb.getByTestId("bill-add-item").click();
    await expect(nb.getByTestId(`pick-${G500}`)).toContainText("None left");
    await nb.getByTestId(`pick-${G500}`).click();
    await nb.getByTestId(`line-${G500}`).locator('input[name="qty"]').fill("1");
    await nb.getByTestId("bill-save").click();
    await expect(nb).toContainText(`No ${G500} in stock.`);
    await shot(page, "refused-none-left");
  });

  await test.step("11. an opening stock typo (5 Gangajal 500 ml) taken back with Undo; profit unchanged", async () => {
    const p0 = await profit();
    await page.goto("/inventory");
    await page.getByTestId("btn-opening").click();
    const of = page.getByTestId("opening-form");
    await of.getByTestId(`opening-row-${G500}`).locator('input[name^="qty-"]').fill("5");
    await of.getByTestId("opening-save").click();
    await expect(page.getByText("Opening stock added: 1 product, worth ₹125 at cost.")).toBeVisible();
    expect(await onHand(G500)).toBe(5);
    await page.getByTestId("btn-opening").click();
    const typo = of.getByTestId("opening-past").locator("li").first();
    await expect(typo).toContainText(G500);
    await shot(page, "opening-entered-before");
    page.once("dialog", (d) => void d.accept());
    await typo.getByTestId("opening-undo").click();
    await expect(page.getByText(/Opening stock OPN-.* taken back\./)).toBeVisible();
    expect(await onHand(G500)).toBe(0);
    expect(await profit()).toEqual(p0);
  });

  await test.step("12. Rose water goes up to ₹32 from next week: shown as coming, bills until then keep ₹30", async () => {
    // (prices made today and changed today are a correction of today's price, so the change starts later here)
    await page.goto("/masters/prices");
    await page.getByTestId("change-prices").click();
    await page.getByLabel(`New price of ${ROSE}`).fill("32");
    await page.getByTestId("price-from").fill(addDays(today, 7));
    await shot(page, "price-change");
    await page.getByTestId("save-prices").click();
    await expect(page.getByTestId("prices-table")).toContainText("32");
    await shot(page, "price-coming");
    await newBill(shop, [[ROSE, "1"]]);
    await expect(rate(ROSE)).toHaveValue("30");
    await dateBill(lastWeek);
    await expect(rate(ROSE)).toHaveValue("30");
  });

  await test.step("13. a Wholesale group gets Rose water at ₹28; a Wholesale customer's bill shows 28, Sai Pooja still 30", async () => {
    await page.goto("/bills?groups=1");
    await page.locator('input[name="groupName"]').fill("Wholesale");
    await page.getByTestId("group-add").click();
    // the new group opens at once, ready for its prices
    await expect(page.getByTestId("group-sheet")).toContainText("Wholesale");
    await page.getByTestId(`group-price-${ROSE}`).fill("28");
    await shot(page, "group-wholesale");
    await page.getByTestId("group-save").click();
    await expect(page.getByTestId("group-sheet")).toContainText("Saved.");
    await page.goto("/bills?tab=customers");
    await page.getByTestId("customer-new").click();
    const cf = page.getByTestId("client-form");
    await cf.locator('input[name="name"]').fill("Big Buyer");
    await cf.locator('select[name="groupId"]').selectOption({ label: "Wholesale" });
    await cf.getByTestId("client-save").click();
    await expect(sheet).toContainText("Big Buyer");
    await newBill("Big Buyer", [[ROSE, "1"]]);
    await expect(rate(ROSE)).toHaveValue("28");
    await shot(page, "bill-wholesale-rate");
    await newBill(shop, [[ROSE, "1"]]);
    await expect(rate(ROSE)).toHaveValue("30");
  });

  await test.step("14. a wrong bill cancelled: stock, what he owes and profit go back", async () => {
    const p0 = await profit();
    const stock0 = await onHand(ROSE);
    await newBill(shop, [[ROSE, "2"]]);
    await nb.getByTestId("bill-save").click();
    await expect(bill.getByTestId("bill-balance")).toHaveText("₹60");
    expect(await onHand(ROSE)).toBe(stock0 - 2);
    await bill.getByTestId("bill-cancel").click();
    await bill.locator('input[name="reason"]').fill("wrong bill");
    await shot(page, "cancel-bill");
    await bill.getByTestId("bill-cancel-save").click();
    await expect(bill.getByRole("status")).toContainText("Bill cancelled");
    expect(await onHand(ROSE)).toBe(stock0);
    expect(await profit()).toEqual(p0);
    await page.goto("/bills?tab=customers");
    await page.getByTestId(`customer-row-${shop}`).click();
    await expect(sheet.getByTestId("customer-balance")).toHaveText("₹880");
  });

  await test.step("15. paying more than he owes (₹5,000 of ₹880): the ₹4,120 extra is shown as kept for his next bill", async () => {
    await sheet.getByTestId("customer-money").click();
    const rm = page.getByTestId("receive-money");
    await rm.locator('input[name="receiveAmount"]').fill("5000");
    await expect(rm.getByTestId("receive-advance")).toHaveText("That is ₹4,120 more than they owe (₹880). The ₹4,120 is kept as their advance, for their next bill.");
    await expect(rm.getByTestId("receive-save")).toBeEnabled();
    await shot(page, "overpay");
  });

  await test.step("16. stock bought: 100 Rose water at 22 paid in cash (a new vendor), then 100 on credit (owed until paid)", async () => {
    const stock0 = await onHand(ROSE);
    await page.goto("/purchases?tab=receipts");
    await page.getByTestId("mr-new").click();
    const form = page.getByTestId("mr-form-vendor");
    await form.getByTestId("mr-new-vendor-name").fill("Haridwar Agencies");
    await form.getByTestId("mr-paid-cash").click();
    await form.getByTestId("mr-add").selectOption({ label: `${ROSE} (pcs)` });
    await form.getByLabel(`Received quantity of ${ROSE}`).fill("100");
    await form.getByLabel(`Rate of ${ROSE}`).fill("22");
    await shot(page, "bought-cash");
    await form.getByTestId("mr-save").click();
    await expect(page.getByTestId("receipt-doc")).toContainText("Haridwar Agencies");
    expect(await onHand(ROSE)).toBe(stock0 + 100);
    let spend = await getJson(r, "/api/spend");
    expect((spend.owed as { name: string }[]).find((o) => o.name === "Haridwar Agencies")).toBeUndefined();

    await page.getByTestId("mr-new").click();
    await form.getByTestId("mr-vendor").selectOption({ label: "Haridwar Agencies" });
    await form.getByTestId("mr-paid-credit").click();
    await form.getByTestId("mr-add").selectOption({ label: `${ROSE} (pcs)` });
    await form.getByLabel(`Received quantity of ${ROSE}`).fill("100");
    await form.getByLabel(`Rate of ${ROSE}`).fill("22");
    await form.getByTestId("mr-save").click();
    await expect(page.getByTestId("receipt-doc")).toContainText("Haridwar Agencies");
    expect(await onHand(ROSE)).toBe(stock0 + 200);
    spend = await getJson(r, "/api/spend");
    expect((spend.owed as { name: string; owed: number }[]).find((o) => o.name === "Haridwar Agencies")?.owed).toBe(2200);
    await page.goto("/bills");
    await expect(page.getByTestId("home-vendors-owed")).toContainText("₹2,200");
    await shot(page, "home-vendors-owed");
    await page.goto("/spent");
    await expect(page.getByTestId("owed-Haridwar Agencies")).toContainText("₹2,200");
    await shot(page, "money-spent-owed");
  });

  await test.step("17. 3 Rose water damaged: stock drops 3 and the profit shows it as a loss", async () => {
    const stock0 = await onHand(ROSE);
    const p0 = await profit();
    await page.goto("/inventory");
    await page.getByTestId("btn-issue").click();
    const f = page.getByTestId("issue-form");
    // in his words, with no "Sold at counter" filled in for him
    await expect(page.getByRole("dialog", { name: "Damaged / given free" })).toBeVisible();
    await expect(f.getByPlaceholder("What happened, e.g. broken, given free (optional)")).toHaveValue("");
    await f.getByTestId("issue-item").selectOption({ label: `${ROSE} (pcs)` });
    await f.locator('input[name="qty"]').fill("3");
    await f.getByPlaceholder("What happened, e.g. broken, given free (optional)").fill("broken bottles");
    await shot(page, "damaged");
    await f.getByRole("button", { name: "Take out of stock" }).click();
    await expect(appStatus(page)).toHaveText(`✓ 3 pcs ${ROSE} taken out of stock.`);
    expect(await onHand(ROSE)).toBe(stock0 - 3);
    const rows: { line: string; amount: number }[] = (await getJson(r, `/api/reports/trade-profit?kind=month&period=${month}`)).rows;
    const after = await profit();
    // the sales stay; the 3 bottles (at 20 each, the oldest stock first) come off the profit somewhere
    expect(after.sales).toBe(p0.sales);
    const total = (rs: { line: string; amount: number }[]) => rs.find((x) => /^(Profit|Net profit)/.test(x.line))?.amount;
    expect(total(rows)).toBeDefined();
    expect(total(rows)).toBe(480 - 60);
  });

  await test.step("18. Telugu: bills, customers and stock read in Telugu", async () => {
    await page.goto("/bills");
    await page.getByRole("button", { name: "తెలుగు" }).click();
    await expect(page.getByTestId("home-tiles")).toBeVisible();
    await shot(page, "te-home");
    await page.goto(`/bills?tab=customers`);
    await expect(page.getByTestId(`customer-row-${shop}`)).toBeVisible();
    await shot(page, "te-customers");
    await page.goto("/inventory");
    await expect(page.getByTestId(`stock-row-${ROSE}`).getByTestId("on-hand")).toContainText("పీసులు");
    await shot(page, "te-stock");
    await page.getByRole("button", { name: "English" }).click();
  });

  await test.step("19. on a phone: a bill made there, nothing running off the screen", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: await page.context().storageState() });
    const phone = await ctx.newPage();
    const off = async () => phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await phone.goto("/bills");
    await phone.getByTestId("home-new-bill").click();
    await phone.getByTestId("customer-picker").locator('input[type="search"]').fill(shop);
    await phone.getByTestId("customer-picker").getByRole("button", { name: new RegExp(shop) }).click();
    const pnb = phone.getByTestId("new-bill");
    await pnb.getByTestId(`pick-${ROSE}`).click();
    await pnb.getByTestId(`line-${ROSE}`).locator('input[name="qty"]').fill("6");
    await expect(pnb.getByTestId("bill-total")).toHaveText("₹180");
    expect(await off()).toBeLessThanOrEqual(0);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/${String(++n).padStart(2, "0")}-phone-bill.png`, fullPage: true });
    await pnb.getByTestId("bill-save").click();
    await expect(phone.getByTestId("bill-sheet").getByTestId("bill-balance")).toHaveText("₹180");
    expect(await off()).toBeLessThanOrEqual(0);
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/${String(++n).padStart(2, "0")}-phone-bill-saved.png`, fullPage: true });
    await ctx.close();
  });

  await test.step("20. a Staff login: makes bills, but no profit, reports or taking money", async () => {
    await page.goto("/users");
    await page.getByTestId("new-user").click();
    const uf = page.getByTestId("user-form");
    await uf.locator('input[name="displayName"]').fill("Ravi");
    await uf.locator('input[name="username"]').fill(`ravi${tag}`);
    await uf.locator('select[name="role"]').selectOption({ label: "Staff" });
    await uf.locator('input[name="password"]').fill("ravi-pass-123");
    await shot(page, "new-staff-user");
    await uf.getByRole("button", { name: "Create user" }).click();
    await expect(page.getByTestId(`user-row-ravi${tag}`)).toBeVisible();

    await page.request.post("/api/auth/switch", { data: { username: `ravi${tag}` } });
    expect((await page.request.post("/api/auth/password", { data: { current: "ravi-pass-123", next: "ravi-pass-456" } })).ok()).toBeTruthy();
    await page.goto("/bills");
    await expect(page.getByTestId("home-new-bill")).toBeVisible();
    await expect(page.getByTestId("home-money")).toHaveCount(0);
    await expect(page.getByTestId("home-tiles")).not.toContainText("Profit");
    await expect(page.getByTestId("home-vendors-owed")).toHaveCount(0);
    await shot(page, "staff-home");
    expect((await page.request.get(`/api/reports/trade-profit?kind=month&period=${month}`)).status()).toBe(403);
    // no stock bought (what things cost is the owner's)
    expect((await page.request.get("/api/purchases/receipts")).status()).toBe(403);
    await newBill(shop, [[ROSE, "1"]]);
    await nb.getByTestId("bill-save").click();
    await expect(bill.getByTestId("bill-balance")).toHaveText("₹30");
    await shot(page, "staff-bill");
  });
});
