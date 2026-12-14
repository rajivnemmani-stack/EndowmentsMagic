import { expect, test, type Page } from "@playwright/test";
import { addDays, todayIST } from "@/modules/platform/dates";
import { appStatus, addStaff, getJson, newShop, type Shop, switchTo } from "@/tests/e2e/helpers";

/**
 * What the trader decided, each on a brand-new shop:
 *  - billing more than the app's stock is a warning he can save past (he doesn't always know his stock)
 *  - money beyond what a customer owes is kept as their advance, for their next bill
 *  - staff can mark stock damaged, but it waits for the owner's OK; the owner's own goes through
 *  - staff stay out of money: no purchases, no stock costs
 */

const SHOTS = process.env.SHOTS;
let n = 0;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await expect(page.locator(".animate-pulse")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/d${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
}

const onHand = async (s: Shop) => ((await getJson(s.r, "/api/bills/setup")).products as { id: number; onHand: number }[]).find((p) => p.id === s.productId)!.onHand;
const profit = async (s: Shop) => {
  const rows: { line: string; amount: number }[] = (await getJson(s.r, `/api/reports/trade-profit?kind=month&period=${todayIST().slice(0, 7)}`)).rows;
  const v = (l: string) => {
    const row = rows.find((x) => x.line === l);
    expect(row, `the "${l}" line`).toBeDefined();
    return row!.amount;
  };
  return { sales: v("Sales"), cost: v("Cost of the goods sold") };
};
const statement = async (s: Shop) => (await getJson(s.r, `/api/bills/customers/${s.customerId}`)).statement as { balance: number; advance: number; received: number };

/** A bill for the shop's customer through the bill screen; returns before saving. */
async function startBill(page: Page, s: Shop, qty: string) {
  const nb = page.getByTestId("new-bill");
  await page.goto("/bills?tab=bills");
  await page.getByTestId("bills-new").click();
  await page.getByTestId("customer-picker").locator('input[type="search"]').fill(s.customer);
  await page.getByTestId("customer-picker").getByRole("button", { name: new RegExp(s.customer) }).click();
  await nb.getByTestId(`pick-${s.product}`).click();
  await nb.getByTestId(`line-${s.product}`).locator('input[name="qty"]').fill(qty);
  return nb;
}

test("selling more than the app's stock: a warning he can save past; stock goes below zero until what he bought is entered; profit at cost", async ({ page }) => {
  test.setTimeout(120_000);
  const s = await newShop(page);
  const bill = page.getByTestId("bill-sheet");

  // 15 when the app has 10: warned, not blocked
  const nb = await startBill(page, s, "15");
  await nb.getByTestId("bill-save").click();
  await expect(nb.getByTestId("bill-short")).toContainText(`Only 10 pcs of ${s.product} in stock (the bill has 15).`);
  await expect(nb.getByTestId("bill-short")).toContainText("save anyway: the stock will show below zero");
  await shot(page, "oversell-warning");
  // changing the bill asks again
  await nb.getByTestId(`line-${s.product}`).locator('input[name="qty"]').fill("16");
  await expect(nb.getByTestId("bill-short")).toHaveCount(0);
  await nb.getByTestId(`line-${s.product}`).locator('input[name="qty"]').fill("15");
  await nb.getByTestId("bill-save").click();
  await nb.getByTestId("bill-save-anyway").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹450");
  expect(await onHand(s)).toBe(-5);
  // the 5 he didn't enter are costed at his cost price, so the profit is right already
  expect(await profit(s)).toEqual({ sales: 450, cost: -300 });

  // the stock screen shows it below zero, in red, and says what to do
  await page.goto("/inventory");
  const row = page.getByTestId(`stock-row-${s.product}`);
  await expect(row.getByTestId("on-hand")).toContainText("-5");
  await expect(row.getByTestId("stock-short")).toHaveText("Sold more than was entered. Add what you bought.");
  await shot(page, "stock-below-zero");

  // what he bought comes in (20 at ₹22): it covers the 5 first; the 5 really cost ₹22, not ₹20
  const supplier = await s.r.post("/api/suppliers", { data: { name: `Agency ${s.tag}` } });
  expect(supplier.ok()).toBeTruthy();
  const supplierId = ((await getJson(s.r, "/api/suppliers")).suppliers as { id: number; name: string }[]).find((x) => x.name === `Agency ${s.tag}`)!.id;
  const got = await s.r.post("/api/purchases/receipts", { data: { source: "vendor", supplierId, receivedOn: todayIST(), paid: "cash", lines: [{ itemId: s.productId, qty: 20, rate: 22, expiryDate: null, lotNo: null }] } });
  expect(got.ok(), await got.text()).toBeTruthy();
  expect(await onHand(s)).toBe(15);
  expect(await profit(s)).toEqual({ sales: 450, cost: -310 });
  await page.reload();
  await expect(row.getByTestId("on-hand")).toContainText("15");
  await expect(row.getByTestId("stock-short")).toHaveCount(0);
  // 15 left, all from the ₹22 batch
  await expect(row.getByTestId("stock-value")).toHaveText("₹330");

  // a bill within stock never warns
  const nb2 = await startBill(page, s, "2");
  await nb2.getByTestId("bill-save").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹60");
  expect(await onHand(s)).toBe(13);
});

test("a bill cancelled while stock is below zero puts the stock back to where it was", async ({ page }) => {
  const s = await newShop(page);
  const bill = page.getByTestId("bill-sheet");
  const nb = await startBill(page, s, "12");
  await nb.getByTestId("bill-save").click();
  await nb.getByTestId("bill-save-anyway").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹360");
  expect(await onHand(s)).toBe(-2);
  await bill.getByTestId("bill-cancel").click();
  await bill.locator('input[name="reason"]').fill("wrong bill");
  await bill.getByTestId("bill-cancel-save").click();
  await expect(bill.getByRole("status")).toContainText("Bill cancelled");
  expect(await onHand(s)).toBe(10);
  expect(await profit(s)).toEqual({ sales: 0, cost: 0 });
});

/** Stock bought from a vendor, paid in cash: [qty, rate] lines of the shop's product. */
async function buy(s: Shop, lines: [number, number][]) {
  const name = `Agency ${s.tag}`;
  let v = ((await getJson(s.r, "/api/suppliers")).suppliers as { id: number; name: string }[]).find((x) => x.name === name);
  if (!v) {
    expect((await s.r.post("/api/suppliers", { data: { name } })).ok()).toBeTruthy();
    v = ((await getJson(s.r, "/api/suppliers")).suppliers as { id: number; name: string }[]).find((x) => x.name === name)!;
  }
  const got = await s.r.post("/api/purchases/receipts", { data: { source: "vendor", supplierId: v.id, receivedOn: todayIST(), paid: "cash", lines: lines.map(([qty, rate]) => ({ itemId: s.productId, qty, rate, expiryDate: null, lotNo: null })) } });
  expect(got.ok(), await got.text()).toBeTruthy();
}
const stockWorth = async (s: Shop) => ((await getJson(s.r, "/api/inventory/stock?type=finished_good")).stock as { itemId: number; value: number | null }[]).find((x) => x.itemId === s.productId)?.value ?? 0;
/** A bill through the API (the screen is tested above); allowShort as "Save anyway". */
async function billApi(s: Shop, qty: number, allowShort = false): Promise<number> {
  const res = await s.r.post("/api/bills", { data: { clientId: s.customerId, billDate: todayIST(), dueDate: null, notes: null, lines: [{ itemId: s.productId, qty, rate: null }], ...(allowShort ? { allowShort: true } : {}) } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).id;
}
const cancelApi = async (s: Shop, id: number) => expect((await s.r.post(`/api/bills/${id}/cancel`, { data: { reason: "wrong bill" } })).ok()).toBeTruthy();

test("stock costs stay right: a short bill cancelled after what was bought filled it; stock put back fills a short; two purchases fill it once each", async ({ page }) => {
  const s = await newShop(page);
  // 12 sold with 10 in stock, then 20 bought at 22: the 2 really cost 22 (+₹4)
  const b1 = await billApi(s, 12, true);
  await buy(s, [[20, 22]]);
  expect(await profit(s)).toEqual({ sales: 360, cost: -244 });
  // the bill was wrong: everything goes back as if it never happened, the 20 at what they cost
  await cancelApi(s, b1);
  expect(await onHand(s)).toBe(30);
  expect(await stockWorth(s)).toBe(10 * 20 + 20 * 22);
  expect(await profit(s)).toEqual({ sales: 0, cost: 0 });

  // 25 sold (5 short), then an earlier bill of 10 is cancelled: its 10 fill the 5
  const s2 = await newShop(page);
  const b2 = await billApi(s2, 4);
  await billApi(s2, 11, true);
  expect(await onHand(s2)).toBe(-5);
  await cancelApi(s2, b2);
  expect(await onHand(s2)).toBe(-1);
  // the app and the server agree: 1 short, so even 1 more warns
  const tooMany = await s2.r.post("/api/bills", { data: { clientId: s2.customerId, billDate: todayIST(), dueDate: null, notes: null, lines: [{ itemId: s2.productId, qty: 1, rate: null }] } });
  expect(tooMany.status()).toBe(422);
  await buy(s2, [[1, 20]]);
  expect(await onHand(s2)).toBe(0);
  expect(await stockWorth(s2)).toBe(0);

  // 30 sold (20 short at 20), then 10 bought at 22 and 10 at 25: +₹20 and +₹50, once each
  const s3 = await newShop(page);
  await billApi(s3, 30, true);
  expect(await profit(s3)).toEqual({ sales: 900, cost: -600 });
  await buy(s3, [[10, 22]]);
  expect(await profit(s3)).toEqual({ sales: 900, cost: -620 });
  await buy(s3, [[10, 25]]);
  expect(await onHand(s3)).toBe(0);
  expect(await stockWorth(s3)).toBe(0);
  expect(await profit(s3)).toEqual({ sales: 900, cost: -670 });
});

test("money beyond what a customer owes is kept as their advance and pays their next bill; cancelling that bill gives it back", async ({ page }) => {
  test.setTimeout(120_000);
  const s = await newShop(page);
  const bill = page.getByTestId("bill-sheet");
  const sheet = page.getByTestId("customer-sheet");
  const rm = page.getByTestId("receive-money");

  // a ₹90 bill, then ₹200 paid
  const nb = await startBill(page, s, "3");
  await nb.getByTestId("bill-save").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹90");
  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  await sheet.getByTestId("customer-money").click();
  await rm.locator('input[name="receiveAmount"]').fill("200");
  await expect(rm.getByTestId("receive-advance")).toHaveText("That is ₹110 more than they owe (₹90). The ₹110 is kept as their advance, for their next bill.");
  await expect(rm.getByTestId("receive-save")).toBeEnabled();
  await shot(page, "overpay-advance");
  await rm.getByTestId("receive-save").click();
  await expect(rm.getByRole("status")).toContainText("₹110 kept as their advance, for their next bill.");
  await expect(rm.getByTestId("receive-owes")).toHaveText("Paid ahead ₹110");
  expect(await statement(s)).toMatchObject({ balance: -110, advance: 110, received: 200 });
  // money that came in this month: all ₹200, once
  expect((await getJson(s.r, "/api/bills/home")).month.received).toBe(200);
  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  await expect(sheet.getByTestId("customer-advance")).toHaveText("₹110");
  // the money that came in: ₹90 for the bill and ₹110 kept, ₹200 in all
  const got = sheet.getByTestId("customer-payments");
  await expect(got.locator("li")).toHaveCount(2);
  await expect(got).toContainText("for INV-");
  await expect(got.locator("li", { hasText: "kept as their advance, for their next bills" })).toContainText("₹110");
  await shot(page, "customer-paid-ahead");
  await page.goto("/bills?tab=customers");
  await expect(page.getByTestId(`customer-row-${s.customer}`).getByTestId("customer-row-advance")).toHaveText("₹110 paid ahead");

  // the next bill (₹60) is paid from it at once
  const nb2 = await startBill(page, s, "2");
  await nb2.getByTestId("bill-save").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹0");
  await expect(bill.getByTestId("bill-from-advance")).toHaveText("₹60");
  await shot(page, "bill-paid-from-advance");
  expect(await statement(s)).toMatchObject({ balance: -50, advance: 50, received: 200 });
  // still ₹200 came in, not ₹260
  expect((await getJson(s.r, "/api/bills/home")).month.received).toBe(200);

  // a wrong bill: cancelling it gives the ₹60 back to the advance
  await bill.getByTestId("bill-cancel").click();
  await bill.locator('input[name="reason"]').fill("wrong bill");
  await bill.getByTestId("bill-cancel-save").click();
  await expect(bill.getByRole("status")).toContainText("Bill cancelled");
  expect(await statement(s)).toMatchObject({ balance: -110, advance: 110 });

  // a bill bigger than the advance: the advance pays part, the rest is owed
  const nb3 = await startBill(page, s, "5");
  await nb3.getByTestId("bill-save").click();
  await expect(bill.getByTestId("bill-balance")).toHaveText("₹40");
  expect(await statement(s)).toMatchObject({ balance: 40, advance: 0 });

  // paying for bills he ticked can't run over: it is for those bills
  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  await sheet.getByTestId("customer-money").click();
  await rm.getByTestId("spread-choose").click();
  await rm.getByTestId("receive-bills").locator('input[type="checkbox"]').first().check();
  await rm.locator('input[name="receiveAmount"]').fill("100");
  await expect(rm.getByTestId("receive-too-much")).toBeVisible();
  await expect(rm.getByTestId("receive-save")).toBeDisabled();
});

test("money from a customer who owes nothing is kept as their advance", async ({ page }) => {
  const s = await newShop(page);
  const sheet = page.getByTestId("customer-sheet");
  const rm = page.getByTestId("receive-money");
  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  await sheet.getByTestId("customer-money").click();
  await expect(rm.getByTestId("receive-nothing-owed")).toBeVisible();
  await rm.locator('input[name="receiveAmount"]').fill("500");
  await rm.getByTestId("receive-save").click();
  await expect(rm.getByRole("status")).toContainText(`Received ₹500 from ${s.customer}. ₹500 kept as their advance`);
  expect(await statement(s)).toMatchObject({ balance: -500, advance: 500, received: 500 });
  // the same ₹500 entered again from a screen that still showed "owes nothing": refused, not a second advance
  const setupCash = (await getJson(s.r, "/api/bills/setup")).cashAccounts[0].id;
  const twice = await s.r.post(`/api/bills/customers/${s.customerId}/receive`, { data: { amount: 500, paidOn: todayIST(), cashAccountId: setupCash, instrumentRef: null, dueIds: null, balanceWas: 0 } });
  expect(twice.status()).toBe(409);
  expect(await statement(s)).toMatchObject({ advance: 500, received: 500 });

  // it was typed by mistake: undone, as if it never came
  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("customer-sheet").getByTestId("advance-undo").click();
  await expect(page.getByTestId("customer-sheet").getByRole("status")).toContainText("The ₹500 advance is undone.");
  expect(await statement(s)).toMatchObject({ balance: 0, advance: 0, received: 0 });
  expect((await getJson(s.r, "/api/bills/home")).month.received).toBe(0);
  await expect(page.getByTestId("customer-sheet").getByTestId("customer-payments")).toHaveCount(0);

  const cash = (await getJson(s.r, "/api/bills/setup")).cashAccounts[0].id;
  // a caller that doesn't say what it showed as owed (an older app) can't make an advance
  const blind = await s.r.post(`/api/bills/customers/${s.customerId}/receive`, { data: { amount: 100, paidOn: todayIST(), cashAccountId: cash, instrumentRef: null, dueIds: null } });
  expect(blind.status()).toBe(422);
  // once a bill has used an advance, it can't be undone (the bill would have to go first)
  expect((await s.r.post(`/api/bills/customers/${s.customerId}/receive`, { data: { amount: 100, paidOn: todayIST(), cashAccountId: cash, instrumentRef: null, dueIds: null, balanceWas: 0 } })).ok()).toBeTruthy();
  await billApi(s, 2);
  const st = (await getJson(s.r, `/api/bills/customers/${s.customerId}`)).statement as { payments: { advance: { id: number; undoable: boolean } | null }[] };
  const adv = st.payments.find((p) => p.advance)!.advance!;
  expect(adv.undoable).toBe(false);
  const refused = await s.r.post(`/api/payments/advances/${adv.id}/undo`, { data: { reason: "test" } });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).message).toBe("A bill has already used part of this advance. Cancel that bill first.");
});

test("an old balance typed by mistake while they have an advance can still be undone, and the advance comes back", async ({ page }) => {
  const s = await newShop(page);
  const sheet = page.getByTestId("customer-sheet");
  const cash = (await getJson(s.r, "/api/bills/setup")).cashAccounts[0].id;
  expect((await s.r.post(`/api/bills/customers/${s.customerId}/receive`, { data: { amount: 2000, paidOn: todayIST(), cashAccountId: cash, instrumentRef: null, dueIds: null, balanceWas: 0 } })).ok()).toBeTruthy();
  const old = (amount: number) => s.r.post(`/api/bills/customers/${s.customerId}/old-balance`, { data: { amount, asOn: addDays(todayIST(), -10), note: null } });

  // ₹1,000: the advance pays all of it, so it leaves the unpaid list, but it is still there to undo
  expect((await old(1000)).ok()).toBeTruthy();
  expect(await statement(s)).toMatchObject({ advance: 1000 });
  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  const paidAhead = sheet.getByTestId("customer-old-paid-ahead");
  await expect(paidAhead).toContainText("₹1,000 of ₹1,000 paid from their advance");
  page.once("dialog", (d) => void d.accept());
  await paidAhead.getByTestId("old-undo").click();
  await expect(sheet.getByRole("status")).toContainText("Old balance of ₹1,000 removed.");
  expect(await statement(s)).toMatchObject({ advance: 2000, balance: -2000 });

  // ₹10,000 (meant ₹1,000): the advance pays ₹2,000 of it; undo still offered, the ₹2,000 comes back
  expect((await old(10000)).ok()).toBeTruthy();
  expect(await statement(s)).toMatchObject({ advance: 0, balance: 8000 });
  await page.reload();
  const row = sheet.getByTestId("customer-open").getByTestId("open-old");
  await expect(row).toContainText("₹2,000 of ₹10,000 paid from their advance");
  page.once("dialog", (d) => void d.accept());
  await row.getByTestId("old-undo").click();
  await expect(sheet.getByRole("status")).toContainText("Old balance of ₹10,000 removed.");
  expect(await statement(s)).toMatchObject({ advance: 2000, balance: -2000 });
});

test("opening stock typed wrong after a short sale can still be undone; money can't be dated ahead", async ({ page }) => {
  const s = await newShop(page);
  // 15 sold with 10 in stock, then opening stock typed as 1000 (meant 100): it fills the 5 at once
  await billApi(s, 15, true);
  const opened = await s.r.post("/api/inventory/opening", { data: { date: addDays(todayIST(), -3), lines: [{ itemId: s.productId, qty: 1000, unitCost: 20 }] } });
  expect(opened.ok(), await opened.text()).toBeTruthy();
  expect(await onHand(s)).toBe(995);
  const { docNo } = (await opened.json()) as { docNo: string };
  const list = (await getJson(s.r, "/api/inventory/opening")).entries as { docNo: string; canUndo: boolean; filledShort: boolean }[];
  expect(list.find((o) => o.docNo === docNo)).toMatchObject({ canUndo: true, filledShort: true });
  const undone = await s.r.post(`/api/inventory/opening/${docNo}/undo`, { data: {} });
  expect(undone.ok(), await undone.text()).toBeTruthy();
  // back to 5 sold before they were entered, at the expected cost
  expect(await onHand(s)).toBe(-5);
  expect(await profit(s)).toEqual({ sales: 450, cost: -300 });

  // money from a customer dated next week is refused, even when it would all be an advance
  const s2 = await newShop(page);
  const ahead = await s2.r.post(`/api/bills/customers/${s2.customerId}/receive`, { data: { amount: 500, paidOn: addDays(todayIST(), 7), cashAccountId: (await getJson(s2.r, "/api/bills/setup")).cashAccounts[0].id, instrumentRef: null, dueIds: null, balanceWas: 0 } });
  expect(ahead.status()).toBe(422);
  expect(await statement(s2)).toMatchObject({ advance: 0, received: 0 });
});

test("goods that had already expired don't fill an earlier oversale", async ({ page }) => {
  const s = await newShop(page);
  await billApi(s, 12, true); // 2 short, today
  // a batch entered late, bought 10 days ago, that expired 5 days ago: it can't have been sold today
  const late = await s.r.post("/api/inventory/receive", { data: { itemId: s.productId, qty: 5, receivedOn: addDays(todayIST(), -10), expiryDate: addDays(todayIST(), -5) } });
  expect(late.ok(), await late.text()).toBeTruthy();
  const moves = (await getJson(s.r, `/api/inventory/moves?itemId=${s.productId}`)).moves as { note: string | null }[];
  expect(moves.filter((m) => m.note === "Covers stock sold before it was entered")).toHaveLength(0);
  // a good batch fills it
  expect((await s.r.post("/api/inventory/receive", { data: { itemId: s.productId, qty: 5, receivedOn: todayIST() } })).ok()).toBeTruthy();
  const after = (await getJson(s.r, `/api/inventory/moves?itemId=${s.productId}`)).moves as { qty: number; note: string | null }[];
  expect(after.filter((m) => m.note === "Covers stock sold before it was entered").map((m) => m.qty)).toEqual([-2]);
});

test("receiving money: 'I'll choose' with nothing ticked says to tick; no advance for a customer who is not active", async ({ page }) => {
  const s = await newShop(page);
  await billApi(s, 2);
  const rm = page.getByTestId("receive-money");
  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  await page.getByTestId("customer-sheet").getByTestId("customer-money").click();
  await rm.getByTestId("spread-choose").click();
  await rm.locator('input[name="receiveAmount"]').fill("50");
  await expect(rm.getByTestId("receive-too-much")).toHaveCount(0);
  await rm.getByTestId("receive-save").click();
  await expect(rm.getByRole("alert")).toContainText("Tick the bills this money is for");

  // a customer who is not active can't be given an advance (no bill could ever use it)
  const off = await s.r.put(`/api/clients/${s.customerId}`, { data: { name: s.customer, creditDays: 30, active: false } });
  expect(off.ok(), await off.text()).toBeTruthy();
  const cash = (await getJson(s.r, "/api/bills/setup")).cashAccounts[0].id;
  const res = await s.r.post(`/api/bills/customers/${s.customerId}/receive`, { data: { amount: 500, paidOn: todayIST(), cashAccountId: cash, instrumentRef: null, dueIds: null, balanceWas: 60 } });
  expect(res.status()).toBe(422);
  expect((await res.json()).message).toBe(`${s.customer} is not active`);
});

test("a back-dated bill saved past the stock is filled at once by stock already entered later", async ({ page }) => {
  const s = await newShop(page);
  // the 10 came in 5 days ago; a bill from a week ago for 3 is short on its day
  const res = await s.r.post("/api/bills", { data: { clientId: s.customerId, billDate: addDays(todayIST(), -7), dueDate: null, notes: null, lines: [{ itemId: s.productId, qty: 3, rate: null }], allowShort: true } });
  expect(res.ok(), await res.text()).toBeTruthy();
  // the 3 come out of the 10 now: 7 left, all agree, and the 3 cost what the 10 cost
  expect(await onHand(s)).toBe(7);
  expect(await stockWorth(s)).toBe(140);
  expect(await profit(s)).toMatchObject({ cost: -60 });
  await billApi(s, 7);
  const more = await s.r.post("/api/bills", { data: { clientId: s.customerId, billDate: todayIST(), dueDate: null, notes: null, lines: [{ itemId: s.productId, qty: 1, rate: null }] } });
  expect(more.status()).toBe(422);
});

test("staff: damaged stock waits for the owner's OK on Home; the owner's own goes straight through; no purchases or stock costs", async ({ page }) => {
  test.setTimeout(120_000);
  const s = await newShop(page);
  const roles = (await getJson(s.r, "/api/users")).roles as { id: number; name: string }[];
  const staff = `ravi${s.tag}`;
  const made = await s.r.post("/api/users", { data: { username: staff, displayName: "Ravi", phone: null, email: null, roleId: roles.find((x) => x.name === "Staff")!.id, password: "ravi-pass-123", mustChangePassword: true } });
  expect(made.ok(), await made.text()).toBeTruthy();
  const asStaff = async () => {
    await s.r.post("/api/auth/switch", { data: { username: staff } });
  };
  const asOwner = async () => {
    await s.r.post("/api/auth/switch", { data: { username: s.owner } });
  };
  await asStaff();
  expect((await s.r.post("/api/auth/password", { data: { current: "ravi-pass-123", next: "ravi-pass-456" } })).ok()).toBeTruthy();

  // staff stay out of purchases and what stock cost
  expect((await s.r.get("/api/purchases/receipts")).status()).toBe(403);
  await page.goto("/inventory");
  await expect(page.getByTestId(`stock-row-${s.product}`)).toBeVisible();
  await expect(page.getByTestId("btn-bought")).toHaveCount(0);
  await expect(page.getByTestId("stock-value")).toHaveCount(0);
  await expect(page.locator("header").getByRole("link", { name: /^Stock bought/ })).toHaveCount(0);

  /** Ravi marks some damaged: it goes to the owner, stock unchanged. */
  async function staffDamaged(qty: string) {
    await page.goto("/inventory");
    await page.getByTestId("btn-issue").click();
    const f = page.getByTestId("issue-form");
    await f.getByTestId("issue-item").selectOption({ label: `${s.product} (pcs)` });
    await f.locator('input[name="qty"]').fill(qty);
    await f.getByPlaceholder("What happened, e.g. broken, given free (optional)").fill("dropped");
    await expect(f).toContainText("The owner sees this on their Home and says OK before the stock changes.");
    await f.getByRole("button", { name: "Send to the owner" }).click();
    await expect(page.getByTestId("ap-toast")).toContainText("Sent to the owner for approval");
    await expect(page.getByTestId("ap-toast").getByRole("link")).toHaveCount(0);
    await expect(page.getByTestId("issue-form")).toHaveCount(0);
  }
  // a bill for more than the stock: staff are told to ask the owner (they don't enter stock)
  const short = await s.r.post("/api/bills", { data: { clientId: s.customerId, billDate: todayIST(), dueDate: null, notes: null, lines: [{ itemId: s.productId, qty: 50, rate: null }] } });
  expect((await short.json()).message).toContain("Lower the quantity, or ask the owner to add what was bought.");

  await staffDamaged("2");
  await shot(page, "staff-damaged-sent");
  // a double tap (same request key) sends it once
  const key = `dbl-${s.tag}`;
  const tap = () => s.r.post("/api/inventory/issue", { data: { itemId: s.productId, qty: 1, date: todayIST(), note: "double tap" }, headers: { "Idempotency-Key": key } });
  expect((await tap()).status()).toBe(202);
  expect((await tap()).status()).toBe(202);
  const waiting = (await getJson(s.r, "/api/approvals?box=mine")).requests as { id: number; title: string }[];
  const doubles = waiting.filter((r) => r.title.startsWith("Damaged / given free: 1 pcs"));
  expect(doubles).toHaveLength(1);
  expect((await s.r.post(`/api/approvals/${doubles[0].id}/withdraw`, { data: {} })).ok()).toBeTruthy();
  expect(await onHand(s)).toBe(10);
  // staff can't OK their own
  const mine = ((await getJson(s.r, "/api/approvals?box=mine")).requests as { id: number; status: string }[]).filter((r) => r.status === "pending");
  expect(mine).toHaveLength(1);
  expect((await s.r.post(`/api/approvals/${mine[0].id}/decide`, { data: { approve: true, note: null } })).status()).toBe(403);
  expect(await onHand(s)).toBe(10);

  // the owner sees it on Home and says OK: the stock drops
  await asOwner();
  await page.goto("/inventory");
  // the bell says so too, and takes him to Home (a shop has no approvals screen)
  await expect(page.getByTestId("ap-badge")).toHaveText("1");
  await page.getByTestId("ap-bell").click();
  await expect(page.getByRole("menu")).toContainText("1 request waiting for your approval");
  await expect(page.getByRole("menu").getByRole("link", { name: /Approvals/ })).toHaveCount(0);
  await page.getByRole("menu").getByRole("menuitem").first().click();
  await expect(page).toHaveURL(/\/bills$/);
  const asked = page.getByTestId("home-asked");
  await expect(asked).toContainText("Waiting for your OK");
  await expect(asked).toContainText(`Ravi marked 2 pcs ${s.product} as damaged / given free`);
  await shot(page, "owner-ok-on-home");
  await asked.getByTestId("asked-ok").click();
  await expect(asked).toHaveCount(0);
  expect(await onHand(s)).toBe(8);
  // the stock entry says who asked
  const moves = (await getJson(s.r, `/api/inventory/moves?itemId=${s.productId}`)).moves as { qty: number; note: string | null }[];
  expect(moves.find((m) => m.qty === -2)?.note).toBe("dropped - asked by Ravi");

  // Ravi sees the answer in his bell; once seen, it clears
  await asStaff();
  await page.goto("/bills");
  await expect(page.getByTestId("ap-badge")).toHaveText("1");
  await page.getByTestId("ap-bell").click();
  await expect(page.getByRole("menu")).toContainText("Damaged / given free: 2 pcs");
  await expect(page.getByRole("menu")).toContainText("Approved");
  await expect(page.getByRole("menu").getByRole("link")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("ap-bell")).toBeVisible();
  await expect(page.getByTestId("ap-badge")).toHaveCount(0);

  // six answers at once: the bell shows five, and only those count as seen; the sixth stays new
  for (let i = 1; i <= 6; i++) {
    const r = await s.r.post("/api/inventory/issue", { data: { itemId: s.productId, qty: 0.1 * i, date: todayIST(), note: `batch ${i}` }, headers: { "Idempotency-Key": `six-${s.tag}-${i}` } });
    expect(r.status(), await r.text()).toBe(202);
  }
  await asOwner();
  const six = ((await getJson(s.r, "/api/approvals?box=todo")).requests as { id: number }[]).slice(0, 6);
  for (const r of six) expect((await s.r.post(`/api/approvals/${r.id}/decide`, { data: { approve: false, note: null } })).ok()).toBeTruthy();
  await asStaff();
  expect((await getJson(s.r, "/api/approvals/summary")).summary.decided).toBe(6);
  await page.goto("/bills");
  await page.getByTestId("ap-bell").click();
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveCount(5);
  await expect.poll(async () => (await getJson(s.r, "/api/approvals/summary")).summary.decided).toBe(1);
  // the answers stay on screen while he reads them, even when the list refreshes
  const refreshed = page.waitForResponse((r) => r.url().includes("/api/approvals/summary"));
  await page.evaluate(() => window.dispatchEvent(new Event("tp-approvals-changed")));
  await refreshed;
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveCount(5);
  await page.reload();
  await expect(page.getByTestId("ap-badge")).toHaveText("1");

  // newer requests still waiting don't push the last answer off the list
  const waitingIds: number[] = [];
  for (let i = 1; i <= 5; i++) {
    const r = await s.r.post("/api/inventory/issue", { data: { itemId: s.productId, qty: 0.01 * i, date: todayIST(), note: `later ${i}` }, headers: { "Idempotency-Key": `later-${s.tag}-${i}` } });
    expect(r.status(), await r.text()).toBe(202);
    waitingIds.push((await r.json()).requestId);
  }
  await page.reload();
  await page.getByTestId("ap-bell").click();
  await expect.poll(async () => (await getJson(s.r, "/api/approvals/summary")).summary.decided).toBe(0);
  await page.getByTestId("ap-bell").click();
  for (const id of waitingIds) expect((await s.r.post(`/api/approvals/${id}/withdraw`, { data: {} })).ok()).toBeTruthy();

  // another one, and he says Not OK: nothing changes
  await staffDamaged("3");
  await asOwner();
  await page.goto("/bills");
  await expect(asked).toContainText(`Ravi marked 3 pcs ${s.product}`);
  await asked.getByTestId("asked-no").click();
  await expect(asked).toHaveCount(0);
  expect(await onHand(s)).toBe(8);

  // the owner's own goes straight through
  await page.goto("/inventory");
  await page.getByTestId("btn-issue").click();
  const f = page.getByTestId("issue-form");
  await f.getByTestId("issue-item").selectOption({ label: `${s.product} (pcs)` });
  await f.locator('input[name="qty"]').fill("1");
  await f.getByRole("button", { name: "Take out of stock" }).click();
  await expect(appStatus(page)).toHaveText(`✓ 1 pcs ${s.product} taken out of stock.`);
  expect(await onHand(s)).toBe(7);

  // Ravi asks for 7, but 5 are sold before the owner says OK: he is told why nothing changed
  await asStaff();
  await staffDamaged("7");
  await asOwner();
  await billApi(s, 5);
  await page.goto("/bills");
  await asked.getByTestId("asked-ok").click();
  await expect(asked.getByRole("alert")).toContainText("It could not be done:");
  await expect(asked.getByRole("alert")).toContainText(`Only 2 pcs of ${s.product}`);
  await shot(page, "owner-ok-failed");
  expect(await onHand(s)).toBe(2);
  await asked.getByTestId("asked-dismiss").click();
  await expect(asked).toHaveCount(0);
});

test("on WhatsApp: a bill for more than the stock goes through with a note; money beyond what is owed is kept as an advance", async ({ page }) => {
  const s = await newShop(page);
  /** He sends a WhatsApp message; returns the assistant's newest reply to him. */
  async function say(text: string): Promise<string> {
    const res = await s.r.post("/api/messages/simulate", { data: { from: s.phone, body: text } });
    expect(res.ok(), await res.text()).toBeTruthy();
    const out = (await getJson(s.r, "/api/messages")).outbox as { to: string; body: string }[];
    return out[0].body;
  }
  // a bill for 12 when the app has 10
  expect(await say(`bill ${s.customer}: 12 Kumkum ${s.tag}`)).toContain("Reply YES");
  const saved = await say("YES");
  expect(saved).toContain("₹360.00");
  expect(saved).toContain(`Note: only 10 pcs of ${s.product} was in stock. Stock shows below zero until you add what you bought.`);
  expect(await onHand(s)).toBe(-2);

  // ₹500 for a ₹360 bill: the ₹140 is kept for the next bill
  const asked = await say(`${s.customer} paid 500`);
  expect(asked).toContain("₹360.00 clears what they owe; the other ₹140.00 is kept as their advance, for their next bill.");
  const done = await say("YES");
  expect(done).toContain("₹140.00 kept as their advance");
  expect(done).toContain("has ₹140.00 paid ahead");
  expect(await statement(s)).toMatchObject({ balance: -140, advance: 140 });

  // owes nothing, no amount: it asks for the amount rather than guessing
  expect(await say(`${s.customer} paid full`)).toContain("To keep money as their advance, say the amount");

  // a customer on WhatsApp with money ahead: the bill they get says it is paid, not "please make payment"
  const ganesh = `Ganesh Stores ${s.tag}`;
  const phone = `+9191${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  expect((await s.r.post("/api/clients", { data: { name: ganesh, creditDays: 30, phone, whatsappOptIn: true } })).ok()).toBeTruthy();
  await say(`${ganesh} paid 100`);
  await say("YES");
  // what he confirms already shows the advance paying it
  const draft = await say(`bill ${ganesh}: 2 Kumkum ${s.tag}`);
  expect(draft).toContain("Paid from your advance 60 rs");
  expect(draft).toContain("Reply YES");
  expect(await say("YES")).toContain("has ₹40.00 paid ahead");
  const outbox = (await getJson(s.r, "/api/messages")).outbox as { to: string; body: string }[];
  // stored as WhatsApp addresses them: digits only
  const toThem = outbox.find((m) => m.to === phone.slice(1))!;
  expect(toThem.body).toContain("Paid from your advance 60 rs");
  expect(toThem.body).toContain("Advance left for your next bill 40 rs");
  expect(toThem.body).not.toContain("Please make payment");

  // the advance changes between the draft and YES (another bill used it): the reply says what really happened
  expect(await say(`bill ${ganesh}: 2 Kumkum ${s.tag}`)).toContain("Paid from your advance 40 rs");
  const gid = ((await getJson(s.r, "/api/clients")).clients as { id: number; name: string }[]).find((c) => c.name === ganesh)!.id;
  const other = await s.r.post("/api/bills", { data: { clientId: gid, billDate: todayIST(), dueDate: null, notes: null, lines: [{ itemId: s.productId, qty: 1, rate: null }], allowShort: true } });
  expect(other.ok(), await other.text()).toBeTruthy();
  const changed = await say("YES");
  expect(changed).toContain("Note: their advance paid ₹10.00 of this bill. The draft said ₹40.00.");

  // the same money entered twice: he drafts "paid" on WhatsApp, staff enter it in the app first;
  // his YES is refused instead of turning it into a second, made-up advance
  await billApi(s, 10, true); // ₹300: their ₹140 advance pays part, ₹160 owed
  expect(await statement(s)).toMatchObject({ balance: 160 });
  expect(await say(`${s.customer} paid 160`)).toContain("Reply YES");
  const cash = (await getJson(s.r, "/api/bills/setup")).cashAccounts[0].id;
  const inApp = await s.r.post(`/api/bills/customers/${s.customerId}/receive`, { data: { amount: 160, paidOn: todayIST(), cashAccountId: cash, instrumentRef: null, dueIds: null, balanceWas: 160 } });
  expect(inApp.ok(), await inApp.text()).toBeTruthy();
  const before = await statement(s);
  expect(await say("YES")).toContain("Their balance changed just now");
  expect(await statement(s)).toEqual(before);
});

test("on a phone: the stock warning, the advance note and the owner's OK box fit the screen", async ({ page }) => {
  test.setTimeout(120_000);
  const s = await newShop(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const nb = await startBill(page, s, "15");
  await nb.getByTestId("bill-save").click();
  await expect(nb.getByTestId("bill-short")).toBeVisible();
  await expect(nb.getByTestId("bill-save-anyway")).toBeInViewport({ ratio: 1 });
  await fits();
  await shot(page, "phone-oversell-warning");
  await nb.getByTestId("bill-save-anyway").click();
  await expect(page.getByTestId("bill-sheet").getByTestId("bill-balance")).toHaveText("₹450");

  await page.goto(`/bills?tab=customers&customer=${s.customerId}`);
  await page.getByTestId("customer-sheet").getByTestId("customer-money").click();
  const rm = page.getByTestId("receive-money");
  await rm.locator('input[name="receiveAmount"]').fill("500");
  await expect(rm.getByTestId("receive-advance")).toBeVisible();
  await fits();
  await shot(page, "phone-advance-note");

  await page.goto("/inventory");
  await expect(page.getByTestId(`stock-row-${s.product}`).getByTestId("stock-short")).toBeVisible();
  await fits();
  await shot(page, "phone-stock-below-zero");

  const staff = `ravi${s.tag}`;
  await addStaff(s.r, staff);
  await switchTo(s.r, staff);
  await s.r.post("/api/inventory/issue", { data: { itemId: s.productId, qty: 1, date: todayIST(), note: "broken" } });
  await switchTo(s.r, s.owner);
  await page.goto("/bills");
  await expect(page.getByTestId("home-asked")).toBeVisible();
  await expect(page.getByTestId("home-asked").getByTestId("asked-ok")).toBeInViewport({ ratio: 1 });
  await fits();
  await shot(page, "phone-owner-ok");
});
