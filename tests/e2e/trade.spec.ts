import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { addDays, todayIST } from "@/modules/platform/dates";
import { actAs } from "@/tests/e2e/helpers";

/**
 * The trader's day on the phone-first bills screen (demo business "Sri Pooja Traders", user trader).
 * Each run uses a new customer and brings in its own stock, so runs never depend on each other
 * (the stock counts assume no other test bills these products at the same moment).
 */

interface Setup {
  customers: { id: number; name: string; balance: number }[];
  groups: { id: number; name: string }[];
  products: { id: number; name: string; onHand: number; listPrice: number | null }[];
}
const setup = async (r: APIRequestContext): Promise<Setup> => (await r.get("/api/bills/setup")).json();
const onHand = async (r: APIRequestContext, name: string) => (await setup(r)).products.find((p) => p.name === name)!.onHand;
const billsOf = async (r: APIRequestContext, clientId: number): Promise<{ id: number; docNo: string; billDate: string; status: string }[]> =>
  (await (await r.get(`/api/bills?clientId=${clientId}`)).json()).bills;

/** Add items to the open new-bill panel: [product, qty]. */
async function addItems(page: Page, items: [string, string][]) {
  const nb = page.getByTestId("new-bill");
  for (const [name, qty] of items) {
    // a customer picked first opens the product list at once; otherwise "Add an item" opens it
    const picker = nb.getByTestId("product-picker");
    await expect(picker.or(nb.getByTestId("bill-add-item"))).toBeVisible();
    if (!(await picker.isVisible())) await nb.getByTestId("bill-add-item").click();
    await nb.getByTestId(`pick-${name}`).click();
    await nb.getByTestId(`line-${name}`).locator('input[name="qty"]').fill(qty);
    await expect(nb.getByTestId(`line-${name}`).locator('input[name="rate"]')).not.toHaveValue(""); // the customer's rate is in
  }
}

test("trade: bill at the group price, stock and dues, part and spread payments, cancel, promise, grade and colours", async ({ page }) => {
  const today = todayIST();
  const name = `E2E Shop ${Math.random().toString(36).slice(2, 7)}`;
  await actAs(page, "trader");
  const r = page.request;

  // stock bought two months ago, so bills can be dated back
  const s0 = await setup(r);
  const temple = s0.groups.find((g) => g.name === "Temple counters")!;
  const rose = s0.products.find((p) => p.name === "Rosewater")!;
  const ganga = s0.products.find((p) => p.name === "Gangajal")!;
  const supplier = (await (await r.get("/api/suppliers")).json()).suppliers[0];
  const got = await r.post("/api/purchases/receipts", {
    data: { source: "vendor", supplierId: supplier.id, receivedOn: addDays(today, -60), invoiceNo: null, notes: "e2e", lines: [rose, ganga].map((p) => ({ itemId: p.id, qty: 20, rate: 60, expiryDate: null, lotNo: null })) },
  });
  expect(got.ok()).toBe(true);

  // a new customer in the "Temple counters" price group, 15 days to pay
  await page.goto("/bills?tab=customers");
  await page.getByTestId("customer-new").click();
  const cf = page.getByTestId("client-form");
  await cf.locator('input[name="name"]').fill(name);
  await cf.locator('input[name="creditDays"]').fill("15");
  await cf.locator('select[name="groupId"]').selectOption({ label: temple.name });
  await cf.getByTestId("client-save").click();
  const sheet = page.getByTestId("customer-sheet");
  await expect(sheet).toContainText(name);
  const clientId = Number(new URL(page.url()).searchParams.get("customer"));
  expect(clientId).toBeGreaterThan(0);

  // bill 1, dated 40 days back: the rate comes from the group (84, list price 90)
  const before = await onHand(r, "Rosewater");
  await sheet.getByTestId("customer-bill").click();
  const nb = page.getByTestId("new-bill");
  await expect(nb.getByTestId("pick-Rosewater")).toContainText(`${before} doz in stock`);
  await addItems(page, [["Rosewater", "10"]]);
  await expect(nb.getByTestId("line-Rosewater").locator('input[name="rate"]')).toHaveValue("84");
  await expect(nb.getByTestId("line-Rosewater").getByTestId("rate-hint")).toContainText("list price ₹90");
  await nb.locator('input[name="billDate"]').fill(addDays(today, -40));
  await expect(nb.getByTestId("bill-total")).toHaveText("₹840");
  await nb.getByTestId("bill-save").click();
  const bill = page.getByTestId("bill-sheet");
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹840");
  // more than twice its 15 days: very late, in red with the words
  await expect(bill.getByText("Very late")).toBeVisible();
  expect(await onHand(r, "Rosewater")).toBe(before - 10);

  // bill 2, 10 days back (on time), from the bills list
  await page.goto("/bills?tab=bills");
  await page.getByTestId("bills-new").click();
  await page.getByTestId("customer-picker").locator('input[type="search"]').fill(name);
  await page.getByTestId("customer-picker").getByRole("button", { name: new RegExp(name) }).click();
  await expect(nb.getByTestId("pick-Rosewater")).toContainText(`${before - 10} doz in stock`); // the stock fell
  await addItems(page, [["Rosewater", "5"]]);
  await nb.locator('input[name="billDate"]').fill(addDays(today, -10));
  await nb.getByTestId("bill-save").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹420");
  const [b2, b1] = await billsOf(r, clientId);

  // both dues appear, coloured and labelled
  await page.goto(`/bills?tab=bills`);
  const row1 = page.getByTestId(`bill-row-${b1.docNo}`);
  await expect(row1.getByText("Very late")).toHaveClass(/text-red-700/);
  await expect(page.getByTestId(`bill-row-${b2.docNo}`)).toContainText("Unpaid");

  // part payment on bill 2 only
  await page.getByTestId(`bill-row-${b2.docNo}`).click();
  await bill.getByTestId("bill-pay").click();
  await bill.locator('input[name="payAmount"]').fill("100");
  await bill.getByTestId("bill-pay-save").click();
  await expect(bill.getByRole("status")).toContainText("Received ₹100.");
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹320");

  // the customer page: bill 1 untouched, the grade and lateness shown
  await page.goto(`/bills?tab=customers&customer=${clientId}`);
  await expect(sheet.getByTestId(`open-${b1.docNo}`)).toContainText("₹840");
  await expect(sheet.getByTestId(`open-${b2.docNo}`)).toContainText("₹320");
  await expect(sheet.getByTestId("customer-balance")).toHaveText("₹1,160");
  await expect(sheet.getByTestId("customer-credit")).toContainText("a bill is very late now");

  // money that spreads over both bills, oldest first; "Paid in full" fills the whole balance
  await sheet.getByTestId("customer-money").click();
  const rm = page.getByTestId("receive-money");
  await rm.getByTestId("paid-in-full").click();
  await expect(rm.locator('input[name="receiveAmount"]')).toHaveValue("1160");
  await rm.locator('input[name="receiveAmount"]').fill("900");
  await expect(rm.getByTestId("receive-bills")).toContainText("+₹840");
  await expect(rm.getByTestId("receive-bills")).toContainText("+₹60");
  await rm.getByTestId("receive-save").click();
  await expect(rm.getByRole("status")).toContainText(`${b1.docNo} ₹840, ${b2.docNo} ₹60`);
  await rm.getByRole("button", { name: "Close" }).click();
  await expect(sheet.getByTestId("customer-balance")).toHaveText("₹260");
  // bill 1 was paid 25 days late: grade C, with the reason
  await expect(sheet.getByTestId("customer-credit")).toContainText("Grade C");
  await expect(sheet.getByTestId("customer-credit")).toContainText("pays 25 days late on average");

  // a promise for the rest, three days from now
  const promised = addDays(today, 3);
  await sheet.getByTestId("customer-promise").click();
  await sheet.locator('input[name="promisedOn"]').fill(promised);
  await sheet.getByTestId("promise-save").click();
  await expect(sheet.getByRole("status")).toContainText("Promise saved: ₹260");
  await expect(sheet.getByTestId(`open-${b2.docNo}`)).toContainText("promised");

  // bill 3 made by mistake and cancelled: the stock comes back
  const mid = await onHand(r, "Gangajal");
  await sheet.getByTestId("customer-bill").click();
  await addItems(page, [["Gangajal", "2"]]);
  await nb.getByTestId("bill-save").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹168");
  expect(await onHand(r, "Gangajal")).toBe(mid - 2);
  await bill.getByTestId("bill-cancel").click();
  await bill.locator('input[name="reason"]').fill("wrong customer");
  await bill.getByTestId("bill-cancel-save").click();
  await expect(bill.getByRole("status")).toContainText("Bill cancelled");
  await expect(bill.getByText("Cancelled by trader: wrong customer")).toBeVisible();
  expect(await onHand(r, "Gangajal")).toBe(mid);

  // the customers list shows the grade and the promise
  await page.goto("/bills?tab=customers");
  const row = page.getByTestId(`customer-row-${name}`);
  await expect(row.getByTestId("grade")).toHaveText("Grade C");
  await expect(row).toContainText("promised");
});

test("trade: on a phone nothing runs off the side of the screen", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await actAs(page, "trader");
  const s = await setup(page.request);
  const owing = s.customers.find((c) => c.balance > 0)!;
  for (const url of ["/bills", "/bills?tab=bills", "/bills?tab=customers", "/bills?tab=resellers", `/bills?tab=customers&customer=${owing.id}`, "/bills?new=bill", "/bills?groups=1"]) {
    await page.goto(url);
    await expect(page.getByTestId("trade-tab-home")).toBeVisible();
    await expect(page.locator(".animate-pulse")).toHaveCount(0); // everything loaded
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(scroll, url).toBeLessThanOrEqual(client);
  }
  // the main menu folds behind a button
  await page.goto("/bills");
  await page.getByTestId("nav-compact").click();
  await expect(page.getByRole("menuitem", { name: "Customers" })).toBeVisible();
  await ctx.close();
});

test("trade: a trader's own app: his menu only, temple screens send him home, his reports first", async ({ page }) => {
  await actAs(page, "trader");
  await page.goto("/");
  await expect(page).toHaveURL(/\/bills$/);
  const menu = page.locator("header");
  // drop-down groups read "Sales ▾"
  const entry = (name: string) => menu.getByRole("link", { name: new RegExp(`^${name}( ▾)?$`) }).or(menu.getByRole("button", { name: new RegExp(`^${name}( ▾)?$`) }));
  for (const name of ["Home", "Sales", "Stock", "Purchases", "Reports", "Messages", "Setup"]) await expect(entry(name).first()).toBeVisible();
  for (const name of ["Accounts", "Payments", "Approvals", "Daily Sales"]) await expect(entry(name)).toHaveCount(0);

  // a temple screen (an old link, a bookmark) is not part of his app: back home
  for (const url of ["/dashboard", "/projections", "/bom", "/accounts", "/payments?tab=clients", "/masters/raw-materials"]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/bills$/);
  }

  // Setup: his products and prices only, in his words
  await page.goto("/masters/finished-goods");
  await expect(page.getByRole("link", { name: /^Products/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Raw Materials" })).toHaveCount(0);
  await expect(page.getByText("What you sell.", { exact: false })).toBeVisible();

  // Stock: bought through Purchases, no production
  await page.goto("/inventory");
  await expect(page.getByTestId("btn-bought")).toBeVisible();
  await expect(page.getByTestId("btn-produce")).toHaveCount(0);
  await expect(page.getByTestId("inv-tab-raw_material")).toHaveCount(0);

  // Reports: profit, sales and who owes first; no production or donations
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: /^Profit/ })).toBeVisible();
  await expect(page.getByText("Who owes me", { exact: true })).toBeVisible();
  await expect(page.getByText("Production", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/Donations/)).toHaveCount(0);
  expect((await page.request.get("/api/reports/production?kind=month&period=2026-12")).status()).toBe(403);
});

test("trade: Owner, Staff and Viewer; staff make bills but don't see profit or take money; the temple keeps its roles", async ({ page }) => {
  const roleNames = async () => ((await (await page.request.get("/api/users")).json()).roles as { name: string }[]).map((r) => r.name).sort();
  await actAs(page, "trader");
  expect(await roleNames()).toEqual(["Owner", "Staff", "Viewer"]);

  await actAs(page, "shopstaff");
  await page.goto("/bills");
  await expect(page.getByTestId("home-new-bill")).toBeVisible();
  await expect(page.getByTestId("home-money")).toHaveCount(0);
  await expect(page.getByTestId("home-tiles")).toContainText("Sales");
  await expect(page.getByTestId("home-tiles")).not.toContainText("Profit");
  await expect(page.getByTestId("home-tiles")).not.toContainText("Stock value");
  const home = await (await page.request.get("/api/bills/home")).json();
  expect(home.seesProfit).toBe(false);
  expect(home.month.profit).toBe(0);
  expect(home.month.costOfGoods).toBe(0);
  // no reports, users or settings in the menu, and their APIs refuse
  const menu = page.locator("header");
  for (const name of ["Reports", "Setup"]) await expect(menu.getByRole("link", { name: new RegExp(`^${name}`) }).or(menu.getByRole("button", { name: new RegExp(`^${name}`) }))).toHaveCount(name === "Setup" ? 1 : 0);
  expect((await page.request.get("/api/reports/trade-profit?kind=month&period=2026-12")).status()).toBe(403);
  expect((await page.request.get("/api/users")).status()).toBe(403);

  // the temple is untouched: still its own roles
  await actAs(page, "admin");
  expect(await roleNames()).toEqual(expect.arrayContaining(["Administrator", "Executive Officer", "Data Entry Clerk", "Accountant", "Auditor / Viewer"]));
});
