import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { addDays, todayIST } from "@/modules/platform/dates";
import { actAs, addProduct, addStaff, getJson, newShop, switchTo } from "@/tests/e2e/helpers";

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
const setup = (r: APIRequestContext): Promise<Setup> => getJson<Setup>(r, "/api/bills/setup");
const onHand = async (r: APIRequestContext, name: string) => (await setup(r)).products.find((p) => p.name === name)!.onHand;
const billsOf = async (r: APIRequestContext, clientId: number): Promise<{ id: number; docNo: string; billDate: string; status: string }[]> =>
  (await getJson(r, `/api/bills?clientId=${clientId}`)).bills;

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

  // products of its own: other tests sell and buy the demo's Rosewater and Gangajal at the same time,
  // and this one counts stock exactly
  const tag = Math.random().toString(36).slice(2, 7);
  const ROSE = `E2E Rose ${tag}`;
  const GANGA = `E2E Ganga ${tag}`;
  const doz = ((await getJson(r, "/api/masters")).units as { id: number; code: string }[]).find((u) => u.code === "doz")!.id;
  for (const n of [ROSE, GANGA]) expect((await r.post("/api/items", { data: { itemType: "finished_good", name: n, unitId: doz, categoryId: null } })).ok()).toBeTruthy();
  const s0 = await setup(r);
  const temple = s0.groups.find((g) => g.name === "Temple counters")!;
  const rose = s0.products.find((p) => p.name === ROSE)!;
  const ganga = s0.products.find((p) => p.name === GANGA)!;
  // list prices 90 and 84; the temple counters pay 84 for the rose water
  expect((await r.post("/api/prices", { data: { effectiveFrom: today, groupId: null, note: null, prices: [{ itemId: rose.id, price: 90 }, { itemId: ganga.id, price: 84 }] } })).ok()).toBeTruthy();
  expect((await r.post("/api/prices", { data: { effectiveFrom: today, groupId: temple.id, note: null, prices: [{ itemId: rose.id, price: 84 }] } })).ok()).toBeTruthy();
  // stock bought two months ago, so bills can be dated back
  const supplier = (await getJson(r, "/api/suppliers")).suppliers[0];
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
  const before = await onHand(r, ROSE);
  await sheet.getByTestId("customer-bill").click();
  const nb = page.getByTestId("new-bill");
  await expect(nb.getByTestId(`pick-${ROSE}`)).toContainText(`${before} doz in stock`);
  await addItems(page, [[ROSE, "10"]]);
  await expect(nb.getByTestId(`line-${ROSE}`).locator('input[name="rate"]')).toHaveValue("84");
  await expect(nb.getByTestId(`line-${ROSE}`).getByTestId("rate-hint")).toContainText("list price ₹90");
  await nb.locator('input[name="billDate"]').fill(addDays(today, -40));
  await expect(nb.getByTestId("bill-total")).toHaveText("₹840");
  await nb.getByTestId("bill-save").click();
  const bill = page.getByTestId("bill-sheet");
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹840");
  // more than twice its 15 days: very late, in red with the words
  await expect(bill.getByText("Very late")).toBeVisible();
  expect(await onHand(r, ROSE)).toBe(before - 10);

  // bill 2, 10 days back (on time), from the bills list
  await page.goto("/bills?tab=bills");
  await page.getByTestId("bills-new").click();
  await page.getByTestId("customer-picker").locator('input[type="search"]').fill(name);
  await page.getByTestId("customer-picker").getByRole("button", { name: new RegExp(name) }).click();
  await expect(nb.getByTestId(`pick-${ROSE}`)).toContainText(`${before - 10} doz in stock`); // the stock fell
  await addItems(page, [[ROSE, "5"]]);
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
  const mid = await onHand(r, GANGA);
  await sheet.getByTestId("customer-bill").click();
  await addItems(page, [[GANGA, "2"]]);
  await nb.getByTestId("bill-save").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹168");
  expect(await onHand(r, GANGA)).toBe(mid - 2);
  await bill.getByTestId("bill-cancel").click();
  await bill.locator('input[name="reason"]').fill("wrong customer");
  await bill.getByTestId("bill-cancel-save").click();
  await expect(bill.getByRole("status")).toContainText("Bill cancelled");
  await expect(bill.getByText("Cancelled by trader: wrong customer")).toBeVisible();
  expect(await onHand(r, GANGA)).toBe(mid);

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
  // his other screens: nothing sticks out past the right edge, not even inside a scrolling panel
  for (const url of ["/inventory", "/purchases?tab=receipts", "/purchases?tab=vendors", "/spent", "/reports", "/users", "/masters/finished-goods"]) {
    await page.goto(url);
    await expect(page.locator(".animate-pulse")).toHaveCount(0);
    const off = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" && r.left < innerWidth && r.right > innerWidth + 1; })
        .map((e) => `${e.tagName} ${(e.textContent ?? "").slice(0, 40)}`)
        .slice(0, 3),
    );
    expect(off, url).toEqual([]);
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
  const list = page.getByTestId("report-list");
  await expect(list.getByText("Who owes me", { exact: true })).toBeVisible();
  await expect(list.getByText("Production", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("report-pick").locator("option", { hasText: "Production" })).toHaveCount(0);
  await expect(page.getByText(/Donations/)).toHaveCount(0);
  expect((await page.request.get("/api/reports/production?kind=month&period=2026-12")).status()).toBe(403);
});

test("trade: Owner, Staff and Viewer; staff make bills but don't see profit or take money; the temple keeps its roles", async ({ page }) => {
  const roleNames = async () => ((await getJson(page.request, "/api/users")).roles as { name: string }[]).map((r) => r.name).sort();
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

test("trade: money spent: bottles come off the profit, stock bought on credit is owed until paid, paid on the spot is settled, undo", async ({ page }) => {
  // a shop of its own, so nothing else running changes its month's totals
  const shop = await newShop(page);
  const r = page.request;
  const today = todayIST();
  const expenses = async () => (await getJson(r, "/api/bills/home")).month.expenses as number;
  const spend = async () => (await getJson(r, "/api/spend")) as { entries: { voucherNo: string; vendor: string | null; amount: number; fromStock: boolean; cancelled: boolean }[]; owed: { name: string; owed: number }[] };
  const e0 = await expenses();
  // a vendor of its own, so other runs don't change what is owed
  const vendor = `E2E Bottles ${Math.random().toString(36).slice(2, 7)}`;
  expect((await r.post("/api/suppliers", { data: { name: vendor } })).ok()).toBe(true);
  const supplierId = ((await getJson(r, "/api/suppliers")).suppliers as { id: number; name: string }[]).find((s) => s.name === vendor)!.id;
  const rose = { id: shop.productId };

  // 200 bottles, paid in cash
  await page.goto("/spent");
  await page.getByTestId("spend-new").click();
  await page.getByTestId("spend-cat-5801").click();
  await page.getByTestId("spend-amount").fill("500");
  await page.getByTestId("spend-note").fill("200 bottles");
  await page.getByTestId("spend-save").click();
  await expect(page.getByTestId("spend-toast")).toContainText("₹500");
  await expect(page.getByTestId("spend-list")).toContainText("Packing: bottles, covers, boxes");
  await expect(page.getByTestId("spend-list")).toContainText("200 bottles");
  expect(await expenses()).toBe(e0 + 500);

  // stock bought on credit: owed to the vendor until paid
  const credit = await r.post("/api/purchases/receipts", {
    data: { source: "vendor", supplierId, receivedOn: today, paid: null, lines: [{ itemId: rose.id, qty: 2, rate: 35, expiryDate: null, lotNo: null }] },
  });
  expect(credit.ok()).toBe(true);
  await page.reload();
  await expect(page.getByTestId(`owed-${vendor}`)).toContainText("₹70");
  await page.getByTestId(`pay-${vendor}`).click();
  await expect(page.getByTestId("spend-amount")).toHaveValue("70");
  await page.getByTestId("spend-paid-online").click();
  await page.getByTestId("spend-save").click();
  await expect(page.getByTestId(`owed-${vendor}`)).toHaveCount(0);
  await expect(page.getByTestId("spend-list")).toContainText(`Paid ${vendor}`);

  // paid in cash when it was bought: settled at once, listed, never owed
  const cash = await r.post("/api/purchases/receipts", {
    data: { source: "vendor", supplierId, receivedOn: today, paid: "cash", lines: [{ itemId: rose.id, qty: 1, rate: 40, expiryDate: null, lotNo: null }] },
  });
  expect(cash.ok()).toBe(true);
  const s = await spend();
  expect(s.owed.find((o) => o.name === vendor)).toBeUndefined();
  expect(s.entries.find((e) => e.vendor === vendor && e.fromStock)?.amount).toBe(40);
  // paying a vendor is not a running cost: the goods' cost is counted when they are sold
  expect(await expenses()).toBe(e0 + 500);

  // a mistake: undo the bottles
  await page.reload();
  const row = page.getByTestId("spend-list").locator("li", { hasText: "200 bottles" });
  page.once("dialog", (d) => void d.accept());
  await row.getByTestId("spend-undo").click();
  await expect(page.getByTestId("spend-toast")).toContainText("no longer counts");
  expect(await expenses()).toBe(e0);

  // staff don't see money spent
  await addStaff(r, `staff${shop.tag}`);
  await switchTo(r, `staff${shop.tag}`);
  expect((await r.get("/api/spend")).status()).toBe(403);
  expect((await r.post("/api/spend", { data: { date: today, category: "5901", amount: 1, paidBy: "cash" } })).status()).toBe(403);
});

test("trade: the past: an old balance, opening stock at cost, a bill dated last week, a part payment that clears the old balance first; profit counts only the new sale", async ({ page }) => {
  const today = todayIST();
  const lastWeek = addDays(today, -7);
  const name = `E2E Old ${Math.random().toString(36).slice(2, 7)}`;
  // a shop of its own: its month's profit is only what this test does
  const shop = await newShop(page);
  const r = page.request;
  await addProduct(r, "Gangajal", "doz", 90);
  await addProduct(r, "Goupanchakam", "doz", 90);
  const staff = `staff${shop.tag}`;
  await addStaff(r, staff);
  const month = lastWeek.slice(0, 7);
  const profit = async () => {
    const rows: { line: string; amount: number }[] = (await getJson(r, `/api/reports/trade-profit?kind=month&period=${month}`)).rows;
    const v = (l: string) => {
      const row = rows.find((x) => x.line === l);
      expect(row, `the "${l}" line`).toBeDefined();
      return row!.amount;
    };
    return { sales: v("Sales"), cost: v("Cost of the goods sold") };
  };

  // the customer, through the screen
  await page.goto("/bills?tab=customers");
  await page.getByTestId("customer-new").click();
  const cf = page.getByTestId("client-form");
  await cf.locator('input[name="name"]').fill(name);
  await cf.getByTestId("client-save").click();
  const sheet = page.getByTestId("customer-sheet");
  await expect(sheet).toContainText(name);

  // "old 320": owed from the last order, no items; it is not a sale
  const p0 = await profit();
  await sheet.getByTestId("customer-old").click();
  const ob = sheet.getByTestId("old-balance-form");
  await ob.locator('input[name="amount"]').fill("320");
  await ob.locator('input[name="asOn"]').fill(addDays(lastWeek, -1));
  await ob.locator('input[name="note"]').fill("last order");
  await ob.getByTestId("old-balance-save").click();
  await expect(sheet.getByTestId("customer-balance")).toHaveText("₹320");
  await expect(sheet.getByTestId("open-old")).toContainText("Old balance");
  await expect(sheet.getByTestId("open-old")).toContainText("last order");
  expect((await profit()).sales).toBe(p0.sales);
  // how they paid before the app is not known: an old balance never lowers their grade
  await expect(sheet.getByTestId("customer-credit")).not.toContainText("late");
  // it goes into the books, so it is the owner's job
  const clientId = Number(new URL(page.url()).searchParams.get("customer"));
  await switchTo(r, staff);
  expect((await page.request.post(`/api/bills/customers/${clientId}/old-balance`, { data: { amount: 10, asOn: today, note: null } })).status()).toBe(403);
  // and staff don't get the buttons: no old balance, no opening stock
  await page.goto(`/bills?tab=customers&customer=${clientId}`);
  await expect(sheet.getByTestId("customer-bill")).toBeVisible();
  await expect(sheet.getByTestId("customer-old")).toHaveCount(0);
  await page.goto("/inventory");
  await expect(page.getByTestId("inv-tab-finished_good")).toBeVisible();
  await expect(page.getByTestId("btn-opening")).toHaveCount(0);
  await switchTo(r, shop.owner);

  // the stock he already had, at what it cost: 1000 dozen Gangajal at ₹60, dated before the bill
  await page.goto("/inventory");
  await page.getByTestId("btn-opening").click();
  const of = page.getByTestId("opening-form");
  await of.locator('input[name="date"]').fill(addDays(lastWeek, -1));
  const row = of.getByTestId("opening-row-Gangajal");
  await row.locator('input[name^="qty-"]').fill("1000");
  // without what it cost, profit would be wrong: it asks for it
  await expect(of.getByTestId("opening-save")).toHaveText("Add stock of 1 product");
  await of.getByTestId("opening-save").click();
  await expect(of.getByRole("alert")).toHaveText("Enter what one doz of Gangajal cost you");
  await row.locator('input[name^="cost-"]').fill("60");
  await expect(of.getByRole("alert")).toHaveCount(0);
  await expect(of.getByTestId("opening-save")).toHaveText("Add stock of 1 product (worth ₹60,000)");
  await of.getByTestId("opening-save").click();
  await expect(page.getByText("Opening stock added: 1 product, worth ₹60,000 at cost.")).toBeVisible();
  // stock already owned is neither a sale nor a cost
  expect(await profit()).toEqual(p0);

  // a typo (5 dozen Goupanchakam at 10) is taken back while none of it was used
  const goupa = await onHand(r, "Goupanchakam");
  await page.getByTestId("btn-opening").click();
  await of.getByTestId("opening-row-Goupanchakam").locator('input[name^="qty-"]').fill("5");
  await of.getByTestId("opening-row-Goupanchakam").locator('input[name^="cost-"]').fill("10");
  await of.getByTestId("opening-save").click();
  expect(await onHand(r, "Goupanchakam")).toBe(goupa + 5);
  await page.getByTestId("btn-opening").click();
  // newest first: the one just added is at the top
  const typo = of.getByTestId("opening-past").locator("li").first();
  await expect(typo).toContainText("Goupanchakam");
  await expect(typo).toContainText("₹50");
  page.once("dialog", (d) => void d.accept());
  await typo.getByTestId("opening-undo").click();
  await expect(page.getByText(/Opening stock OPN-.* taken back\./)).toBeVisible();
  expect(await onHand(r, "Goupanchakam")).toBe(goupa);
  expect(await profit()).toEqual(p0);

  // the new order, dated last week: 10 dozen at 84
  await page.goto("/bills?tab=bills");
  await page.getByTestId("bills-new").click();
  await page.getByTestId("customer-picker").locator('input[type="search"]').fill(name);
  await page.getByTestId("customer-picker").getByRole("button", { name: new RegExp(name) }).click();
  await addItems(page, [["Gangajal", "10"]]);
  const nb = page.getByTestId("new-bill");
  await nb.getByTestId("line-Gangajal").locator('input[name="rate"]').fill("84");
  await nb.locator('input[name="billDate"]').fill(lastWeek);
  await nb.getByTestId("bill-save").click();
  const bill = page.getByTestId("bill-sheet");
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹840");
  // the WhatsApp message adds it up his way: old + new
  await page.evaluate(() => { (window as unknown as { open: (u: string) => void }).open = (u: string) => { (window as unknown as { sent: string }).sent = u; }; });
  await bill.getByTestId("bill-whatsapp").click();
  const sent = decodeURIComponent(await page.evaluate(() => (window as unknown as { sent: string }).sent));
  expect(sent).toContain("320 + 840 = 1160 rs");

  // only the new sale counts: sales +840, cost +600 (10 dozen at 60)
  const p1 = await profit();
  expect(p1.sales - p0.sales).toBe(840);
  expect(p0.cost - p1.cost).toBe(600);

  // he paid 1000 of 1160: the old 320 first, then 680 of the bill
  await page.goto("/bills?tab=customers");
  await page.getByTestId(`customer-row-${name}`).click();
  await sheet.getByTestId("customer-money").click();
  const rm = page.getByTestId("receive-money");
  await expect(rm.getByTestId("receive-bills")).toContainText("Old balance");
  await rm.locator('input[name="receiveAmount"]').fill("1000");
  await expect(rm.getByTestId("receive-bills")).toContainText("+₹320");
  await expect(rm.getByTestId("receive-bills")).toContainText("+₹680");
  await rm.getByTestId("receive-save").click();
  await expect(rm.getByRole("status")).toContainText("Old balance ₹320");
  await rm.getByRole("button", { name: "Close" }).click();
  await expect(sheet.getByTestId("customer-balance")).toHaveText("₹160");
  await expect(sheet.getByTestId("open-old")).toHaveCount(0);
  await expect(sheet.getByTestId("customer-open")).toContainText("₹680 of ₹840 paid");
  await expect(sheet.getByTestId("customer-payments")).toContainText("for Old balance");
  // only the bill was billed in the app; the old balance came from before
  await expect(sheet).toContainText("Billed ₹840, received ₹1,000 in all");

  // an old balance typed by mistake can be taken back while nothing was paid against it
  await sheet.getByTestId("customer-old").click();
  await ob.locator('input[name="amount"]').fill("50");
  await ob.getByTestId("old-balance-save").click();
  await expect(sheet.getByTestId("customer-balance")).toHaveText("₹210");
  page.once("dialog", (d) => void d.accept());
  await sheet.getByTestId("old-undo").click();
  await expect(sheet.getByTestId("customer-balance")).toHaveText("₹160");

  // a bill from before any stock says how to fix it
  const res = await r.post("/api/bills", { data: { clientId: Number(new URL(page.url()).searchParams.get("customer")), billDate: addDays(today, -400), dueDate: null, notes: null, lines: [{ itemId: (await setup(r)).products.find((p) => p.name === "Gangajal")!.id, qty: 1, rate: 84 }] } });
  expect(res.status()).toBe(422);
  expect((await res.json()).message).toContain("Stock → Opening stock");
});

test("trade: one product in sizes (Rose water 100 ml and 500 ml), an old '500 ml …' product made sized, and a bill of both sizes", async ({ page }) => {
  // a shop of its own: "tidy sizes" looks at every product in the shop
  await newShop(page);
  const r = page.request;
  const tag = Math.random().toString(36).slice(2, 6);
  const base = `Rose water ${tag}`;
  const today = todayIST();

  // one product, two sizes, each with its own unit, price and cost
  await page.goto("/masters/finished-goods");
  await page.getByTestId("new-item").click();
  const form = page.getByTestId("item-form");
  await form.locator('input[name="name"]').fill(base);
  const size = (n: number) => form.getByTestId("size-row").nth(n);
  await size(0).locator('input[name="size"]').fill("500");
  await size(0).locator('select[name="soldBy"]').selectOption({ label: "Pieces" });
  await size(0).locator('input[name="price"]').fill("30");
  await size(0).locator('input[name="cost"]').fill("20");
  await size(0).locator('input[name="code"]').fill(`RW${tag}`);
  await form.getByTestId("size-add").click();
  await size(1).locator('input[name="size"]').fill("500");
  await form.getByTestId("item-save").click();
  // the same size twice is caught before anything is saved
  await expect(form.getByRole("alert")).toHaveText("500 ml is there twice. Change one, or untick Still selling on one.");
  await size(1).locator('input[name="size"]').fill("100");
  await expect(form.getByRole("alert")).toHaveCount(0);
  await size(1).locator('select[name="soldBy"]').selectOption({ label: "Dozens" });
  await size(1).locator('input[name="price"]').fill("84");
  await size(1).locator('input[name="cost"]').fill("60");
  await form.getByTestId("item-save").click();
  await expect(page.getByRole("status")).toHaveText(`Saved ${base}.×`);
  // one row, its sizes smallest first, with their prices
  const row = page.getByTestId(`product-row-${base}`);
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId("product-sizes")).toHaveText(/100 ml · doz · ₹84\s*500 ml · pcs · ₹30/);

  // a product made before sizes, "500 ml Gulab": the size comes out of the name in one tap
  const gulab = `Gulab ${tag}`;
  const units = (await (await r.get("/api/masters")).json()).units as { id: number; code: string }[];
  const pcs = units.find((u) => u.code === "pcs")!.id;
  expect((await r.post("/api/items", { data: { itemType: "finished_good", name: `500 ml ${gulab}`, unitId: pcs, categoryId: null } })).ok()).toBeTruthy();
  await page.reload();
  await page.getByTestId(`product-row-500 ml ${gulab}`).click();
  await expect(form.getByTestId("size-in-name")).toContainText(`Make it ${gulab}, size 500 ml`);
  await form.getByTestId("size-from-name").click();
  await expect(form.locator('input[name="name"]')).toHaveValue(gulab);
  await form.getByTestId("item-save").click();
  await expect(page.getByTestId(`product-row-${gulab}`).getByTestId("product-sizes")).toContainText("500 ml");
  // a second size made on its own, under the same name, joins it
  await page.getByTestId("new-item").click();
  await form.locator('input[name="name"]').fill(gulab);
  await size(0).locator('input[name="size"]').fill("1");
  await size(0).locator('select[name="sizeUnit"]').selectOption("l");
  await expect(form.getByTestId("joins-product")).toContainText(`Saving joins it to ${gulab}`);
  await form.getByTestId("item-save").click();
  await expect(page.getByTestId(`product-row-${gulab}`).getByTestId("product-sizes")).toHaveText(/500 ml.*1 L/);

  // all sizes are saved together: a taken code on the new 2 L saves nothing, and the retry works
  await page.getByTestId(`product-row-${gulab}`).click();
  await form.getByTestId("size-add").click();
  await size(2).locator('input[name="size"]').fill("2");
  await size(2).locator('select[name="sizeUnit"]').selectOption("l");
  await size(2).locator('input[name="code"]').fill(`RW${tag}`);
  await size(0).locator('input[name="cost"]').fill("15");
  await form.getByTestId("item-save").click();
  await expect(form.getByRole("alert")).toContainText("already exists");
  const gulabItems = async () => ((await getJson(r, "/api/masters")).items as { name: string; purchasePrice: number | null }[]).filter((i) => i.name.startsWith(gulab));
  expect((await gulabItems()).map((i) => i.name).sort()).toEqual([`${gulab} 1 L`, `${gulab} 500 ml`]);
  expect((await gulabItems()).every((i) => i.purchasePrice === null)).toBeTruthy();
  await size(2).locator('input[name="code"]').fill("");
  await form.getByTestId("item-save").click();
  await expect(page.getByTestId(`product-row-${gulab}`).getByTestId("product-sizes")).toHaveText(/500 ml.*1 L.*2 L/);
  expect((await gulabItems()).find((i) => i.name === `${gulab} 500 ml`)!.purchasePrice).toBe(15);

  // many old products at once: the list offers to make them all sizes, after showing what changes
  const kumkum = `Kumkum ${tag}`;
  expect((await r.post("/api/items", { data: { itemType: "finished_good", name: `${kumkum} 50 gms`, unitId: pcs, categoryId: null } })).ok()).toBeTruthy();
  await page.reload();
  await page.getByTestId("size-tidy-open").click();
  await expect(page.getByTestId("size-tidy-list")).toContainText(`${kumkum} 50 gms→${kumkum}50 g`);
  await page.getByTestId("size-tidy-go").click();
  await expect(page.getByRole("status")).toContainText(/now (a size|sizes)/);
  await expect(page.getByTestId(`product-row-${kumkum}`).getByTestId("product-sizes")).toContainText("50 g");
  await expect(page.getByTestId("size-tidy")).toHaveCount(0);

  // a one-size product switched off can be switched on again
  await page.getByTestId(`product-row-${kumkum}`).click();
  await form.locator('input[name="active"]').uncheck();
  await form.getByTestId("item-save").click();
  await expect(page.getByTestId(`product-row-${kumkum}`)).toHaveCount(0);
  await page.getByText("Show inactive").click();
  await page.getByTestId(`product-row-${kumkum}`).click();
  await form.locator('input[name="active"]').check();
  await form.getByTestId("item-save").click();
  await page.getByText("Show inactive").click();
  await expect(page.getByTestId(`product-row-${kumkum}`)).toContainText("Active");

  // two old products of the same size ("500 ml Neer", "Ne er 500 ml"): only one becomes the size
  const neer = `Neer${tag}`;
  for (const n of [`500 ml ${neer}`, `Ne er${tag} 500 ml`]) expect((await r.post("/api/items", { data: { itemType: "finished_good", name: n, unitId: pcs, categoryId: null } })).ok()).toBeTruthy();
  await page.reload();
  await page.getByTestId("size-tidy-open").click();
  await page.getByTestId("size-tidy-go").click();
  await expect(page.getByRole("status")).toContainText(`Left as they were, as that size is already there: Ne er${tag} 500 ml`);
  await expect(page.getByTestId(`product-row-${neer}`).getByTestId("product-sizes")).toHaveText(/^\s*500 ml · pcs\s*$/);
  // the one left over is retired, so the offer goes away
  await page.getByTestId(`product-row-Ne er${tag} 500 ml`).click();
  await form.locator('input[name="active"]').uncheck();
  await form.getByTestId("item-save").click();
  await expect(page.getByTestId("size-tidy")).toHaveCount(0);

  // his real case: prices set today, then last week's order entered: 24 bottles of 500 ml at 30, 10 dozen of 100 ml at 84
  const products = (await getJson(r, "/api/bills/setup")).products as { id: number; name: string }[];
  const idOf = (n: string) => products.find((p) => p.name === n)!.id;
  const opened = await r.post("/api/inventory/opening", { data: { date: addDays(today, -8), lines: [{ itemId: idOf(`${base} 500 ml`), qty: 100, unitCost: 20 }, { itemId: idOf(`${base} 100 ml`), qty: 50, unitCost: 60 }] } });
  expect(opened.ok(), await opened.text()).toBeTruthy();
  const name = `Sizes shop ${tag}`;
  const client = await r.post("/api/clients", { data: { name, creditDays: 30 } });
  expect(client.ok(), await client.text()).toBeTruthy();
  await page.goto("/bills?tab=bills");
  await page.getByTestId("bills-new").click();
  await page.getByTestId("customer-picker").locator('input[type="search"]').fill(name);
  await page.getByTestId("customer-picker").getByRole("button", { name: new RegExp(name) }).click();
  const nb = page.getByTestId("new-bill");
  // the sizes sit together under the product
  const card = nb.getByTestId(`pick-product-${base}`);
  await expect(card).toContainText("100 ml");
  await expect(card).toContainText("500 ml");
  await addItems(page, [[`${base} 500 ml`, "24"], [`${base} 100 ml`, "10"]]);
  const pastRates = page.waitForResponse((res) => res.url().includes("/api/bills/rates") && res.url().includes(`date=${addDays(today, -7)}`));
  await nb.locator('input[name="billDate"]').fill(addDays(today, -7));
  await pastRates;
  // the prices started today, yet last week's bill still fills them in
  await expect(nb.getByTestId(`line-${base} 500 ml`).locator('input[name="rate"]')).toHaveValue("30");
  await expect(nb.getByTestId(`line-${base} 100 ml`).locator('input[name="rate"]')).toHaveValue("84");
  await expect(nb.getByTestId("bill-total")).toHaveText("₹1,560");
  await nb.getByTestId("bill-save").click();
  const bill = page.getByTestId("bill-sheet");
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹1,560");
  await page.evaluate(() => { (window as unknown as { open: (u: string) => void }).open = (u: string) => { (window as unknown as { sent: string }).sent = u; }; });
  await bill.getByTestId("bill-whatsapp").click();
  const sent = decodeURIComponent(await page.evaluate(() => (window as unknown as { sent: string }).sent));
  expect(sent).toContain(`${base} 500 ml 30*24=720`);
  expect(sent).toContain(`${base} 100 ml 84*10=840`);
  expect(sent).toContain("Total 1560 rs");

  // sizes corrected upwards in one save (500 ml → 1 L while 1 L → 2 L, 2 L → 3 L): names move together
  await page.goto("/masters/finished-goods");
  await page.getByTestId(`product-row-${gulab}`).click();
  await size(0).locator('input[name="size"]').fill("1");
  await size(0).locator('select[name="sizeUnit"]').selectOption("l");
  await size(1).locator('input[name="size"]').fill("2");
  await size(2).locator('input[name="size"]').fill("3");
  await form.getByTestId("item-save").click();
  await expect(page.getByTestId(`product-row-${gulab}`).getByTestId("product-sizes")).toHaveText(/1 L.*2 L.*3 L/);
});

test("trade: a new shop from scratch: plain stock and its worth, a vendor added while buying, a plain receipt, what he owes vendors, clear stock messages, no paying more than owed", async ({ page }) => {
  const tag = Math.random().toString(36).slice(2, 7);
  const today = todayIST();
  const owner = `shop${tag}`;
  // the platform operator opens a new trading business; its owner signs in and picks a password
  await actAs(page, "admin");
  const made = await page.request.post("/api/platform/businesses", { data: { name: `New Shop ${tag}`, nameLocal: null, plan: "trade", orgType: "retail", localLanguage: "te", owner: { displayName: "Owner", username: owner, email: `${owner}@example.com`, phone: null, access: "password", password: "first-pass-123" } } });
  expect(made.ok(), await made.text()).toBeTruthy();
  expect((await page.request.post("/api/auth/switch", { data: { username: owner } })).ok()).toBeTruthy();
  expect((await page.request.post("/api/auth/password", { data: { current: "first-pass-123", next: "second-pass-456" } })).ok()).toBeTruthy();
  const r = page.request;

  // one product that doesn't expire, bought at 20
  const saved = await r.post("/api/products", { data: { sizes: [{ id: null, item: { itemType: "finished_good", name: "Rose water", nameLocal: null, code: null, categoryId: null, unitId: (await getJson(r, "/api/masters")).units.find((u: { code: string }) => u.code === "pcs").id, shelfLifeDays: null, storageId: null, active: true, purchasePrice: 20, preferredSupplierId: null, size: 500, sizeUnit: "ml" } }] } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  const name = "Rose water 500 ml";

  // nothing expires: no expiry columns, batches or Expired tab
  await page.goto("/inventory");
  await expect(page.getByTestId(`stock-row-${name}`)).toBeVisible();
  await expect(page.getByTestId("inv-tab-expired")).toHaveCount(0);
  await expect(page.getByTestId("inv-view-batch")).toHaveCount(0);
  await expect(page.getByTestId("stock-table")).not.toContainText("Expiring soon");

  // Stock bought with no vendors yet: add one right there; the cost price is filled in
  await page.getByTestId("btn-bought").click();
  await page.getByTestId("mr-new").click();
  const form = page.getByTestId("mr-form-vendor");
  await form.getByTestId("mr-new-vendor-name").fill(`Haridwar ${tag}`);
  await form.getByTestId("mr-paid-credit").click();
  await form.getByTestId("mr-add").selectOption({ label: `${name} (pcs)` });
  await form.getByLabel(`Received quantity of ${name}`).fill("100");
  await expect(form.getByLabel(`Rate of ${name}`)).toHaveValue("20");
  await expect(form).not.toContainText("Use-by date");
  await form.getByTestId("mr-save").click();
  const doc = page.getByTestId("receipt-doc");
  await expect(doc).toContainText(`Haridwar ${tag}`);
  await expect(doc).not.toContainText("lot ");
  await expect(doc).not.toContainText("Authorised signatory");

  // the stock and what it is worth
  await page.goto("/inventory");
  await expect(page.getByTestId(`stock-row-${name}`).getByTestId("on-hand")).toContainText("100");
  await expect(page.getByTestId(`stock-row-${name}`).getByTestId("stock-value")).toHaveText("₹2,000");

  // Home: what he owes the vendor, next to what customers owe him
  await page.goto("/bills");
  await expect(page.getByTestId("home-vendors-owed")).toContainText("₹2,000");

  // a customer, and a bill for more than he has: a plain message
  const client = await r.post("/api/clients", { data: { name: `Shop ${tag}`, creditDays: 30 } });
  expect(client.ok(), await client.text()).toBeTruthy();
  const clientId: number = (await client.json()).client.id;
  const itemId = (await setup(r)).products.find((p) => p.name === name)!.id;
  const tooMany = await r.post("/api/bills", { data: { clientId, billDate: today, dueDate: null, notes: null, lines: [{ itemId, qty: 150, rate: 30 }] } });
  expect(tooMany.status()).toBe(422);
  expect((await tooMany.json()).message).toBe(`Only 100 pcs of ${name} in stock (the bill has 150). Lower the quantity, or first add what you bought under Purchases → Stock bought.`);
  // dated before the stock came in: it says to add opening stock for that day
  const early = await r.post("/api/bills", { data: { clientId, billDate: addDays(today, -3), dueDate: null, notes: null, lines: [{ itemId, qty: 5, rate: 30 }] } });
  expect((await early.json()).message).toMatch(new RegExp(`^No ${name} in stock on .+\\. If you already had it on .+, add it under Stock → Opening stock, dated .+ or earlier\\.$`));

  // a bill of 10 at 30, then he enters more than he owes: told at once that the extra is kept as an advance
  expect((await r.post("/api/bills", { data: { clientId, billDate: today, dueDate: null, notes: null, lines: [{ itemId, qty: 10, rate: 30 }] } })).ok()).toBeTruthy();
  await page.goto(`/bills?tab=customers&customer=${clientId}`);
  await page.getByTestId("customer-sheet").getByTestId("customer-money").click();
  const rm = page.getByTestId("receive-money");
  await rm.locator('input[name="receiveAmount"]').fill("500");
  await expect(rm.getByTestId("receive-advance")).toHaveText("That is ₹200 more than they owe (₹300). The ₹200 is kept as their advance, for their next bill.");
  await expect(rm.getByTestId("receive-save")).toHaveText("Save ₹500 received");

  // Telugu: the unit reads in Telugu too
  await page.goto("/inventory");
  await page.getByRole("button", { name: "తెలుగు" }).click();
  await expect(page.getByTestId(`stock-row-${name}`).getByTestId("on-hand")).toContainText("పీసులు");
  await page.getByRole("button", { name: "English" }).click();
});
