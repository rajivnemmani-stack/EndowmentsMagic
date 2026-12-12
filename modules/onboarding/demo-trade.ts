import "server-only";
import { createBill } from "@/modules/billing";
import { itemFacts, seedItems } from "@/modules/catalog";
import { listAccounts } from "@/modules/finance";
import { actorFor, seedUser, userIdByUsername } from "@/modules/identity";
import { createClient, listSuppliers, saveClientGroup, seedSuppliers } from "@/modules/parties";
import { receiveFromCustomer } from "@/modules/payments";
import { type Executor, getDb, updateOrgSettings } from "@/modules/platform";
import { addDays, todayIST } from "@/modules/platform/client";
import { seedPrices } from "@/modules/pricing";
import { receiveDirect } from "@/modules/procurement";

/**
 * A small trading business to try the trade plan with: pooja goods bought in and sold by the
 * dozen on credit, two price groups, a reseller, purchases at cost, a few bills and a part payment.
 * The owner's WhatsApp number comes from DEMO_TRADER_PHONE so a real phone can be used for testing.
 */
export const DEMO_TRADE = { name: "Sri Pooja Traders (demo)", nameLocal: "శ్రీ పూజా ట్రేడర్స్", orgType: "retail" as const, localLanguage: "te" };

/** Step 1, inside the bootstrap transaction: the entity's static setup. */
export async function seedTradeSetup(db: Executor, orgId: number): Promise<void> {
  await seedItems(db, orgId, "finished_good", [
    { name: "Rosewater", nameLocal: "పన్నీరు", unit: "doz", category: "General", shelfLifeDays: 730 },
    { name: "Gangajal", nameLocal: "గంగాజలం", unit: "doz", category: "General", shelfLifeDays: 730 },
    { name: "Goupanchakam", nameLocal: "గోపంచకం", unit: "doz", category: "General", shelfLifeDays: 730 },
  ]);
  await seedSuppliers(db, orgId, [{ name: "Haridwar Pooja Wholesale", phone: "+91 90000 00090" }]);
  await seedPrices(db, orgId, { Rosewater: 90, Gangajal: 90, Goupanchakam: 90 }, "2026-04-01");
  await seedUser(db, orgId, { username: "trader", displayName: "Owner", role: "admin", password: "trader123", phone: process.env.DEMO_TRADER_PHONE || "+91 90000 00001" });
  await seedUser(db, orgId, { username: "shopstaff", displayName: "Shop staff", role: "staff", password: "staff123" });
}

/** Step 2, after it commits: groups, customers, stock and history, through the real APIs. */
export async function seedTradeHistory(orgId: number, ownerUsername = "trader"): Promise<void> {
  const db = await getDb();
  // the actor is read outside any transaction: the embedded database has a single connection
  const owner = await ownerActor(orgId, ownerUsername);
  const ids = await db.transaction(async (tx) => {
    const shops = await saveClientGroup(owner, null, { name: "Vijayawada shops", nameLocal: null, notes: "Retail shops in town", active: true }, tx);
    const temples = await saveClientGroup(owner, null, { name: "Temple counters", nameLocal: null, notes: "Wholesale to temples", active: true }, tx);
    await seedPrices(tx, orgId, { Rosewater: 84, Gangajal: 84, Goupanchakam: 84 }, "2026-04-01", temples.id);
    await seedPrices(tx, orgId, { Rosewater: 95, Gangajal: 92, Goupanchakam: 92 }, "2026-04-01", shops.id);
    const base = { contactPerson: null, email: null, address: null, gstin: null, pan: null, notes: null, active: true, remindersOff: false, whatsappOptIn: true };
    const ramesh = await createClient(owner, { ...base, name: "Ramesh Pooja Stores", phone: "+91 90000 00011", creditDays: 7, groupId: shops.id, isReseller: false }, tx);
    const sai = await createClient(owner, { ...base, name: "Sri Sai Temple Counter", phone: "+91 90000 00012", creditDays: 15, groupId: temples.id, isReseller: false }, tx);
    const lakshmi = await createClient(owner, { ...base, name: "Lakshmi Agencies", phone: "+91 90000 00013", creditDays: 30, groupId: temples.id, isReseller: true }, tx);
    return { ramesh: ramesh.id, sai: sai.id, lakshmi: lakshmi.id };
  });
  await updateOrgSettings(owner, { reminders: { enabled: true, everyDays: 3, fromHour: 9, toHour: 20, maxCount: null } });
  const today = todayIST();
  const items = new Map((await itemFacts(db, orgId, { type: "finished_good" })).map((i) => [i.name, i.id]));
  const [supplier] = await listSuppliers(orgId);
  await db.transaction((tx) =>
    receiveDirect(tx, owner, {
      source: "vendor",
      supplierId: supplier.id,
      donor: null,
      receivedOn: addDays(today, -30),
      invoiceNo: "HPW-118",
      notes: null,
      lines: [...items.values()].map((itemId) => ({ itemId, qty: 120, rate: 60, expiryDate: null, lotNo: null })),
    }),
  );
  const bill = (clientId: number, daysAgo: number, lines: [string, number][]) =>
    db.transaction((tx) => createBill(tx, owner, { clientId, billDate: addDays(today, -daysAgo), dueDate: null, notes: null, lines: lines.map(([n, qty]) => ({ itemId: items.get(n)!, qty, rate: null })) }));
  await bill(ids.ramesh, 18, [["Rosewater", 10], ["Gangajal", 10]]);
  await bill(ids.ramesh, 9, [["Goupanchakam", 10], ["Gangajal", 10], ["Rosewater", 10]]);
  await bill(ids.sai, 25, [["Rosewater", 20], ["Goupanchakam", 10]]);
  await bill(ids.lakshmi, 12, [["Rosewater", 30], ["Gangajal", 20]]);
  const cash = (await listAccounts(orgId)).find((a) => a.isCash && a.active)!;
  await db.transaction((tx) => receiveFromCustomer(tx, owner, { clientId: ids.ramesh, paidOn: addDays(today, -5), amount: 1000, cashAccountId: cash.id, instrumentRef: "GPay", dueIds: null }));
  await db.transaction((tx) => receiveFromCustomer(tx, owner, { clientId: ids.sai, paidOn: addDays(today, -3), amount: 1500, cashAccountId: cash.id, instrumentRef: null, dueIds: null }));
}

async function ownerActor(orgId: number, username: string) {
  const id = await userIdByUsername(username);
  const a = id ? await actorFor(id, orgId) : null;
  if (!a) throw new Error(`demo trade: user ${username} cannot act in entity ${orgId}`);
  return a;
}
