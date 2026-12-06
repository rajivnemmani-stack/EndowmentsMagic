import { expect, test, type Page } from "@playwright/test";
import { actAs } from "@/tests/e2e/helpers";

// one owner's WhatsApp conversation: tests in parallel would answer each other's drafts
test.describe.configure({ mode: "serial" });

/** Pretend a WhatsApp message came in; returns the app's latest answer in the conversation. */
async function write(page: Page, text: string) {
  await page.getByTestId("composer-text").fill(text);
  const reloaded = page.waitForResponse((r) => r.request().method() === "GET" && new URL(r.url()).pathname === "/api/messages");
  await page.getByTestId("composer-send").click();
  await reloaded;
  await expect(page.getByTestId("bubble-in").last()).toContainText(text.split("\n")[0]);
  return page.getByTestId("bubble-out").last();
}

test("messages: the owner tries the WhatsApp assistant: a bill in his format, YES, and a promised day", async ({ page }) => {
  await actAs(page, "trader");
  // the bill below takes 10 doz out of stock: put them in first, so the test can run again and again
  const { items } = await (await page.request.get("/api/masters")).json();
  const rosewater = items.find((i: { name: string }) => i.name === "Rosewater");
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const got = await page.request.post("/api/inventory/receive", { data: { itemId: rosewater.id, qty: 10, receivedOn: today } });
  expect(got.ok(), await got.text()).toBeTruthy();
  await page.goto("/messages");
  await expect(page.getByTestId("channel-banner")).toContainText("WhatsApp: Recorded only");
  await page.getByTestId("try-new").click();
  await expect(page.getByTestId("try-from-me")).toBeChecked();
  await expect(page.getByTestId("assistant-help")).toContainText("Ramesh will pay tuesday");

  let reply = await write(page, "Ramesh\n10 doz Rosewater 84*10=840");
  await expect(page.getByTestId("thread-name")).toHaveText("You");
  await expect(reply).toContainText("Ramesh Pooja Stores");
  await expect(reply).toContainText("YES");
  await expect(reply.getByTestId("bubble-status")).toHaveText("Recorded only");

  reply = await write(page, "YES");
  await expect(reply).toContainText(/Saved INV-\d{4}-\d+/);
  await expect(page.getByTestId("bubble-in").last()).toContainText("What the app did: draft");

  reply = await write(page, "Ramesh will pay tuesday");
  await expect(reply).toContainText("I will ask Ramesh Pooja Stores");
});

test("messages: a customer's 'Ok anna tuesday' notes the promised day", async ({ page }) => {
  await actAs(page, "trader");
  await page.goto("/messages");
  await page.getByTestId("try-new").click();
  await page.getByTestId("try-from-customer").check();
  await page.getByTestId("try-customer").selectOption({ label: "Sri Sai Temple Counter (+91 90000 00012)" });
  const reply = await write(page, "Ok anna tuesday");
  await expect(page.getByTestId("thread-name")).toHaveText("Sri Sai Temple Counter");
  await expect(reply).toContainText("noted for");
  await expect(page.getByTestId("bubble-in").last()).toContainText("What the app did: promise");
  // the conversation is found by name or number
  await page.getByTestId("thread-search").fill("00012");
  await expect(page.getByTestId("threads").locator("li")).toHaveCount(1);
});

test("messages: reminder settings are saved, and due reminders can be sent now", async ({ page }) => {
  await actAs(page, "trader");
  await page.goto("/messages?tab=reminders");
  const card = page.getByTestId("reminder-settings");
  const every = card.getByTestId("rem-every");
  const next = (await every.inputValue()) === "4" ? "3" : "4";
  await every.fill(next);
  await card.getByTestId("rem-save").click();
  await expect(card.getByRole("status")).toHaveText("Saved.");
  await page.reload();
  await expect(page.getByTestId("rem-every")).toHaveValue(next);
  await page.getByTestId("run-reminders").click();
  await expect(page.getByTestId("reminders-due").getByRole("status")).toBeVisible();
  // the clerk of the temple can't change them
  await actAs(page, "clerk");
  expect((await page.request.put("/api/messages/reminders", { data: { enabled: true, everyDays: 2, fromHour: 9, toHour: 20, maxCount: null } })).status()).toBe(403);
});
