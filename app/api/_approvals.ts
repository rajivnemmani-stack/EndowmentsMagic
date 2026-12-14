import "server-only";
import { z } from "zod";
import { type Action, defineAction, registry, type Snapshot, submit } from "@/modules/approvals";
import type { Actor } from "@/modules/identity";
import { ApiError, getDb, idempotencyKey } from "@/modules/platform";
import { formatRupees } from "@/modules/platform/client";
import { sizedName, withoutSize } from "@/modules/catalog/client";
import { CategoryInput, createCategory, createItem, createStorage, createUnit, deleteCategory, deleteItem, ItemInput, itemsForAdmin, ProductInput, reorderItems, saveProduct, StorageInput, UnitInput, updateCategory, updateItem, updateStorage, updateUnit } from "@/modules/catalog";
import { ClientInput, createClient, createSupplier, listClientGroups, listClients, listSuppliers, SupplierInput, updateClient, updateSupplier } from "@/modules/parties";
import { cancelDue, changeDueDate, getDue } from "@/modules/payments";
import { priceHistory, revise, ReviseInput, withdraw } from "@/modules/pricing";
import { activate, deleteBom, getBom, retire } from "@/modules/bom";
import { AccountInput, listAccounts, listVouchers, lockedUpTo, reverse, saveAccount, setLock } from "@/modules/finance";
import { getDay, reopenDay } from "@/modules/sales";
import { getSheetById, reopenSheet } from "@/modules/planning";
import { getPo, poAction, PoInput, updatePo } from "@/modules/procurement";
import { IssueInput, issue } from "@/modules/inventory";
import { FRACTIONAL_CHECKS, RECIPE_RUNS } from "./_ports";

/**
 * Controlled changes (maker → Executive Officer). Every master change, and every change to a
 * transaction that was finally submitted (closed day, submitted month, sent order, posted entry,
 * locked books), is listed here. Each action describes the record before/after in words and applies
 * the change through the owning module — so all of that module's rules still run at approval time.
 * Drafts and new transactions are not here: they change nothing final.
 */

const id = z.number().int().positive();
const yes = (b: boolean) => (b ? "Yes" : "No");
const nameIn = (list: { id: number; name: string }[], x: number | null) => (x === null ? null : (list.find((e) => e.id === x)?.name ?? `#${x}`));
const TYPE = { finished_good: "Product", raw_material: "Raw material", packing_material: "Packing material" } as const;
const notFound = (what: string): never => {
  throw new ApiError(404, "not_found", `${what} not found`);
};

// ---------------- items, units, categories, storage places ----------------

type Masters = Awaited<ReturnType<typeof itemsForAdmin>>;
type ItemFields = z.infer<typeof ItemInput>;

function itemSnap(m: Masters, i: ItemFields): Snapshot {
  return {
    Name: sizedName(i.name, i.size, i.sizeUnit),
    "Local name": i.nameLocal ? sizedName(i.nameLocal, i.size, i.sizeUnit) : null,
    Code: i.code ?? null,
    Type: TYPE[i.itemType],
    Category: nameIn(m.categories, i.categoryId),
    Unit: m.units.find((u) => u.id === i.unitId)?.code ?? `#${i.unitId}`,
    "Shelf life (days)": i.shelfLifeDays ?? null,
    "Storage place": nameIn(m.storages, i.storageId),
    "Usual purchase price": i.purchasePrice === null ? null : formatRupees(i.purchasePrice),
    "Usual vendor": nameIn(m.suppliers, i.preferredSupplierId),
    "In use": yes(i.active),
  };
}
const itemOf = (m: Masters, itemId: number) => m.items.find((i) => i.id === itemId) ?? notFound("Item");
// what the form sends: the product name, without its size
const asItemFields = (i: Masters["items"][number]): ItemFields => ({ ...i, name: i.size === null ? i.name : i.baseName, nameLocal: i.nameLocal === null ? null : withoutSize(i.nameLocal, i.size, i.sizeUnit), sortOrder: undefined });

const itemCreate = defineAction({
  code: "catalog.item.create",
  operation: "create",
  permission: "masters.edit",
  schema: ItemInput,
  describe: async (me, input) => ({ title: `New ${TYPE[input.itemType].toLowerCase()}: ${sizedName(input.name, input.size, input.sizeUnit)}`, ref: `new-item:${sizedName(input.name, input.size, input.sizeUnit).toLowerCase()}`, before: null, after: itemSnap(await itemsForAdmin(me), input) }),
  apply: async (me, input) => ({ item: await createItem(me, input) }),
});

const ItemChange = z.object({ id, input: ItemInput });
const itemUpdate = defineAction({
  code: "catalog.item.update",
  operation: "update",
  permission: "masters.edit",
  schema: ItemChange,
  describe: async (me, p) => {
    const m = await itemsForAdmin(me);
    const cur = itemOf(m, p.id);
    return { title: `Change ${TYPE[cur.itemType].toLowerCase()}: ${cur.name}`, ref: `item:${p.id}`, before: itemSnap(m, asItemFields(cur)), after: itemSnap(m, p.input) };
  },
  apply: async (me, p) => ({ item: await updateItem(me, p.id, p.input, FRACTIONAL_CHECKS) }),
});

// a product and all its sizes as one change: approved (or applied) together, never half
const productSave = defineAction({
  code: "catalog.product.save",
  operation: "update",
  permission: "masters.edit",
  schema: ProductInput,
  describe: async (me, p) => {
    const m = await itemsForAdmin(me);
    const base = p.sizes[0].item.name;
    const olds = p.sizes.flatMap((s) => (s.id === null ? [] : [itemOf(m, s.id)]));
    const snap = (list: ItemFields[]): Snapshot => Object.fromEntries(list.map((i) => [sizedName(i.name, i.size, i.sizeUnit), `${m.units.find((u) => u.id === i.unitId)?.code ?? ""}${i.purchasePrice === null ? "" : `, usual ${formatRupees(i.purchasePrice)}`}${i.active ? "" : ", not selling"}`]));
    return {
      title: `${olds.length ? "Change" : "New"} product: ${base} (${p.sizes.length === 1 ? "1 size" : `${p.sizes.length} sizes`})`,
      ref: olds.length ? `item:${olds[0].id}` : `new-item:${base.toLowerCase()}`,
      before: olds.length ? snap(olds.map(asItemFields)) : null,
      after: snap(p.sizes.map((s) => s.item)),
    };
  },
  apply: async (me, p) => ({ items: await saveProduct(me, p, FRACTIONAL_CHECKS) }),
});

const ById = z.object({ id });
const itemDelete = defineAction({
  code: "catalog.item.delete",
  operation: "delete",
  permission: "masters.delete",
  schema: ById,
  describe: async (me, p) => {
    const m = await itemsForAdmin(me);
    const cur = itemOf(m, p.id);
    // tell the maker now, not after the approval fails
    if (m.inUse.includes(p.id)) throw new ApiError(409, "in_use", "This item is used in projections, stock, sales or recipes — deactivate it instead");
    return { title: `Delete ${TYPE[cur.itemType].toLowerCase()}: ${cur.name}`, ref: `item:${p.id}`, before: itemSnap(m, asItemFields(cur)), after: null };
  },
  apply: async (me, p) => deleteItem(me, p.id),
});

const Reorder = z.object({ ids: z.array(id).max(5000) });
const orderText = (names: string[]) => names.slice(0, 15).join(", ") + (names.length > 15 ? ` … (${names.length} in all)` : "");
const itemReorder = defineAction({
  code: "catalog.item.reorder",
  operation: "update",
  permission: "masters.edit",
  schema: Reorder,
  describe: async (me, p) => {
    const m = await itemsForAdmin(me);
    const ordered = m.items.filter((i) => p.ids.includes(i.id));
    const names = (list: typeof ordered) => list.map((i) => i.name);
    return {
      title: "Change the display / print order of items",
      ref: "items:order",
      before: { Order: orderText(names([...ordered].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id))) },
      after: { Order: orderText(p.ids.map((x) => ordered.find((i) => i.id === x)?.name ?? `#${x}`)) },
    };
  },
  apply: async (me, p) => reorderItems(me, p.ids),
});

const unitSnap = (u: z.infer<typeof UnitInput>): Snapshot => ({ Code: u.code, Name: u.name, "Local name": u.nameLocal ?? null, Decimals: yes(u.allowDecimal), "In use": yes(u.active) });
const unitCreate = defineAction({
  code: "catalog.unit.create",
  operation: "create",
  permission: "masters.edit",
  schema: UnitInput,
  describe: async (_me, u) => ({ title: `New unit: ${u.code}`, ref: `new-unit:${u.code}`, before: null, after: unitSnap(u) }),
  apply: async (me, u) => ({ unit: await createUnit(me, u) }),
});
const UnitChange = z.object({ id, input: UnitInput });
const unitUpdate = defineAction({
  code: "catalog.unit.update",
  operation: "update",
  permission: "masters.edit",
  schema: UnitChange,
  describe: async (me, p) => {
    const cur = (await itemsForAdmin(me)).units.find((u) => u.id === p.id) ?? notFound("Unit");
    return { title: `Change unit: ${cur.code}`, ref: `unit:${p.id}`, before: unitSnap(cur), after: unitSnap(p.input) };
  },
  apply: async (me, p) => ({ unit: await updateUnit(me, p.id, p.input, FRACTIONAL_CHECKS) }),
});

const categorySnap = (c: z.infer<typeof CategoryInput>): Snapshot => ({ Name: c.name, "Local name": c.nameLocal ?? null, "For": TYPE[c.itemType] });
const categoryCreate = defineAction({
  code: "catalog.category.create",
  operation: "create",
  permission: "masters.edit",
  schema: CategoryInput,
  describe: async (_me, c) => ({ title: `New category: ${c.name}`, ref: `new-category:${c.itemType}:${c.name.toLowerCase()}`, before: null, after: categorySnap(c) }),
  apply: async (me, c) => ({ category: await createCategory(me, c) }),
});
const categoryOf = async (me: Actor, x: number) => (await itemsForAdmin(me)).categories.find((c) => c.id === x) ?? notFound("Category");
const CategoryChange = z.object({ id, input: CategoryInput });
const categoryUpdate = defineAction({
  code: "catalog.category.update",
  operation: "update",
  permission: "masters.edit",
  schema: CategoryChange,
  describe: async (me, p) => {
    const cur = await categoryOf(me, p.id);
    return { title: `Change category: ${cur.name}`, ref: `category:${p.id}`, before: categorySnap(cur), after: categorySnap(p.input) };
  },
  apply: async (me, p) => ({ category: await updateCategory(me, p.id, p.input) }),
});
const categoryDelete = defineAction({
  code: "catalog.category.delete",
  operation: "delete",
  permission: "masters.delete",
  schema: ById,
  describe: async (me, p) => {
    const cur = await categoryOf(me, p.id);
    return { title: `Remove category: ${cur.name} (its items stay, without a category)`, ref: `category:${p.id}`, before: categorySnap(cur), after: null };
  },
  apply: async (me, p) => deleteCategory(me, p.id),
});

const storageSnap = (s: z.infer<typeof StorageInput>): Snapshot => ({ Code: s.code, Name: s.name, "Local name": s.nameLocal ?? null, Condition: s.condition ?? null, "In use": yes(s.active) });
const storageCreate = defineAction({
  code: "catalog.storage.create",
  operation: "create",
  permission: "masters.edit",
  schema: StorageInput,
  describe: async (_me, s) => ({ title: `New storage place: ${s.name}`, ref: `new-storage:${s.code}`, before: null, after: storageSnap(s) }),
  apply: async (me, s) => ({ storage: await createStorage(me, s) }),
});
const StorageChange = z.object({ id, input: StorageInput });
const storageUpdate = defineAction({
  code: "catalog.storage.update",
  operation: "update",
  permission: "masters.edit",
  schema: StorageChange,
  describe: async (me, p) => {
    const cur = (await itemsForAdmin(me)).storages.find((s) => s.id === p.id) ?? notFound("Storage place");
    return { title: `Change storage place: ${cur.name}`, ref: `storage:${p.id}`, before: storageSnap(cur), after: storageSnap(p.input) };
  },
  apply: async (me, p) => ({ storage: await updateStorage(me, p.id, p.input) }),
});

// ---------------- vendors ----------------

const vendorSnap = (v: z.infer<typeof SupplierInput>): Snapshot => ({
  Name: v.name,
  "Contact person": v.contactPerson ?? null,
  Phone: v.phone ?? null,
  Email: v.email ?? null,
  Address: v.address ?? null,
  GSTIN: v.gstin ?? null,
  Notes: v.notes ?? null,
  "In use": yes(v.active),
});
const vendorCreate = defineAction({
  code: "parties.vendor.create",
  operation: "create",
  permission: "purchases.edit",
  schema: SupplierInput,
  describe: async (_me, v) => ({ title: `New vendor: ${v.name}`, ref: `new-vendor:${v.name.toLowerCase()}`, before: null, after: vendorSnap(v) }),
  apply: async (me, v) => ({ supplier: await createSupplier(me, v) }),
});
const VendorChange = z.object({ id, input: SupplierInput });
const vendorUpdate = defineAction({
  code: "parties.vendor.update",
  operation: "update",
  permission: "purchases.edit",
  schema: VendorChange,
  describe: async (me, p) => {
    const cur = (await listSuppliers(me.orgId)).find((s) => s.id === p.id) ?? notFound("Vendor");
    return { title: `Change vendor: ${cur.name}`, ref: `vendor:${p.id}`, before: vendorSnap(cur), after: vendorSnap(p.input) };
  },
  apply: async (me, p) => ({ supplier: await updateSupplier(me, p.id, p.input) }),
});

// ---------------- clients ----------------

const groupNames = async (orgId: number) => new Map((await listClientGroups(orgId)).map((g) => [g.id, g.name]));
const clientSnap = (c: z.infer<typeof ClientInput>, groups: Map<number, string>): Snapshot => ({
  Name: c.name,
  "Contact person": c.contactPerson ?? null,
  Phone: c.phone ?? null,
  Email: c.email ?? null,
  Address: c.address ?? null,
  GSTIN: c.gstin ?? null,
  PAN: c.pan ?? null,
  "Usual days to pay": c.creditDays,
  "Customer group": c.groupId === null ? null : (groups.get(c.groupId) ?? `#${c.groupId}`),
  Reseller: yes(c.isReseller),
  "Bills and reminders on WhatsApp": yes(c.whatsappOptIn),
  "Reminders off": yes(c.remindersOff),
  Notes: c.notes ?? null,
  "In use": yes(c.active),
});
const clientCreate = defineAction({
  code: "parties.client.create",
  operation: "create",
  permission: "payments.edit",
  schema: ClientInput,
  describe: async (me, c) => ({ title: `New client: ${c.name}`, ref: `new-client:${c.name.toLowerCase()}`, before: null, after: clientSnap(c, await groupNames(me.orgId)) }),
  apply: async (me, c) => ({ client: await createClient(me, c) }),
});
const ClientChange = z.object({ id, input: ClientInput });
const clientUpdate = defineAction({
  code: "parties.client.update",
  operation: "update",
  permission: "payments.edit",
  schema: ClientChange,
  describe: async (me, p) => {
    const [all, groups] = await Promise.all([listClients(me.orgId), groupNames(me.orgId)]);
    const cur = all.find((c) => c.id === p.id) ?? notFound("Client");
    return { title: `Change client: ${cur.name}`, ref: `client:${p.id}`, before: clientSnap(cur, groups), after: clientSnap(p.input, groups) };
  },
  apply: async (me, p) => ({ client: await updateClient(me, p.id, p.input) }),
});

// ---------------- payment dues (recorded = in the books) ----------------

async function dueSnap(me: Actor, dueId: number) {
  const d = await getDue(me.orgId, dueId);
  const snap: Snapshot = {
    Due: d.docNo,
    [d.direction === "pay" ? "Vendor" : "Client"]: d.partyName,
    Bill: d.billNo,
    For: d.description,
    Amount: formatRupees(d.amount),
    Paid: formatRupees(d.paid),
    "Bill date": d.billDate,
    "Due date": d.dueDate,
    Status: d.status,
  };
  return { d, snap };
}
const DueCancel = z.object({ id, reason: z.string().trim().min(3, "Give a reason").max(200) });
const dueCancel = defineAction({
  code: "payments.due.cancel",
  operation: "delete",
  permission: "payments.edit",
  schema: DueCancel,
  reasonRequired: true,
  describe: async (me, p) => {
    const { d, snap } = await dueSnap(me, p.id);
    // what a customer's advance paid goes back to the advance; only money paid against it blocks
    const paidInMoney = d.payments.filter((x) => !x.fromAdvance).reduce((t, x) => t + x.amount, 0);
    if (paidInMoney > 0) throw new ApiError(409, "has_payments", "Money was already paid against this due, so it can't be cancelled");
    return { title: `Cancel due ${d.docNo} (${d.partyName}, ${formatRupees(d.amount)}) — its entry is reversed`, ref: `due:${p.id}`, before: snap, after: { ...snap, Status: "cancelled" } };
  },
  apply: async (me, p) => (await getDb()).transaction((tx) => cancelDue(tx, me, p.id, p.reason)),
});
const DueDate = z.object({ id, dueDate: z.string() });
const dueDateChange = defineAction({
  code: "payments.due.date",
  operation: "update",
  permission: "payments.edit",
  schema: DueDate,
  describe: async (me, p) => {
    const { d, snap } = await dueSnap(me, p.id);
    return { title: `New due date for ${d.docNo} (${d.partyName}): ${d.dueDate} → ${p.dueDate}`, ref: `due:${p.id}`, before: snap, after: { ...snap, "Due date": p.dueDate } };
  },
  apply: async (me, p) => changeDueDate(me, p.id, p.dueDate),
});

// ---------------- selling prices ----------------

const priceRevise = defineAction({
  code: "pricing.revise",
  operation: "update",
  permission: "prices.edit",
  schema: ReviseInput,
  describe: async (me, p) => {
    const [m, history, groups] = await Promise.all([itemsForAdmin(me), priceHistory(me), listClientGroups(me.orgId)]);
    // the group's own price (or the standard price it falls back to) before the change
    const current = (itemId: number) =>
      (p.groupId === null ? undefined : history.find((h) => h.itemId === itemId && h.groupId === p.groupId && h.state === "current"))?.price ??
      history.find((h) => h.itemId === itemId && h.groupId === null && h.state === "current")?.price ??
      null;
    const label = (itemId: number) => m.items.find((i) => i.id === itemId)?.name ?? `#${itemId}`;
    const group = p.groupId === null ? null : (groups.find((g) => g.id === p.groupId) ?? notFound("Customer group"));
    const rows = p.prices.slice(0, 40);
    return {
      title: `${group ? `${group.name}: selling` : "Selling"} price change from ${p.effectiveFrom} (${p.prices.length} product${p.prices.length === 1 ? "" : "s"})`,
      ref: null,
      before: Object.fromEntries(rows.map((x) => [label(x.itemId), current(x.itemId) === null ? null : formatRupees(current(x.itemId)!)])),
      after: Object.fromEntries(rows.map((x) => [label(x.itemId), formatRupees(x.price)])),
    };
  },
  apply: async (me, p) => {
    await revise(me, p);
    return { ok: true };
  },
});
const priceWithdraw = defineAction({
  code: "pricing.withdraw",
  operation: "delete",
  permission: "prices.edit",
  schema: ById,
  describe: async (me, p) => {
    const [m, history] = await Promise.all([itemsForAdmin(me), priceHistory(me)]);
    const r = history.find((h) => h.id === p.id) ?? notFound("Price change");
    const name = m.items.find((i) => i.id === r.itemId)?.name ?? `#${r.itemId}`;
    return { title: `Withdraw scheduled price of ${name} from ${r.effectiveFrom}`, ref: `price:${p.id}`, before: { Product: name, Price: formatRupees(r.price), From: r.effectiveFrom, Note: r.note }, after: null };
  },
  apply: async (me, p) => withdraw(me, p.id),
});

// ---------------- recipes (bill of materials) ----------------

async function bomDescribe(me: Actor, bomId: number, verb: string) {
  const [bom, m] = await Promise.all([getBom(me, bomId, RECIPE_RUNS), itemsForAdmin(me)]);
  const name = (x: number) => m.items.find((i) => i.id === x)?.name ?? `#${x}`;
  const snap: Snapshot = {
    Product: name(bom.itemId),
    Version: bom.version,
    Status: bom.status,
    "Batch size": bom.outputQty,
    Materials: bom.lines.map((l) => `${name(l.componentId)} ${l.qty}`).join(", "),
  };
  return { bom, title: `${verb} recipe v${bom.version} for ${name(bom.itemId)}`, snap };
}
const bomActivate = defineAction({
  code: "bom.activate",
  operation: "update",
  permission: "bom.edit",
  schema: ById,
  describe: async (me, p) => {
    const d = await bomDescribe(me, p.id, "Start using");
    return { title: d.title, ref: `bom:${p.id}`, before: d.snap, after: { ...d.snap, Status: "active" } };
  },
  apply: async (me, p) => activate(me, p.id),
});
const bomRetire = defineAction({
  code: "bom.retire",
  operation: "update",
  permission: "bom.edit",
  schema: ById,
  describe: async (me, p) => {
    const d = await bomDescribe(me, p.id, "Stop using");
    return { title: d.title, ref: `bom:${p.id}`, before: d.snap, after: { ...d.snap, Status: "archived" } };
  },
  apply: async (me, p) => retire(me, p.id),
});
const bomDelete = defineAction({
  code: "bom.delete",
  operation: "delete",
  permission: "bom.edit",
  schema: ById,
  // a draft is work in progress: discarding it changes nothing final
  needed: async (me, p) => (await getBom(me, p.id, RECIPE_RUNS)).status !== "draft",
  describe: async (me, p) => {
    const d = await bomDescribe(me, p.id, "Delete");
    return { title: d.title, ref: `bom:${p.id}`, before: d.snap, after: null };
  },
  apply: async (me, p) => deleteBom(me, p.id, RECIPE_RUNS),
});

// ---------------- accounts ----------------

const accountSnap = (a: z.infer<typeof AccountInput>): Snapshot => ({ Code: a.code, Name: a.name, "Local name": a.nameLocal ?? null, Type: a.type, Group: a.group, "Cash / bank": yes(a.isCash), "In use": yes(a.active) });
const accountCreate = defineAction({
  code: "finance.account.create",
  operation: "create",
  permission: "accounts.close",
  schema: AccountInput,
  describe: async (_me, a) => ({ title: `New account: ${a.code} ${a.name}`, ref: `new-account:${a.code}`, before: null, after: accountSnap(a) }),
  apply: async (me, a) => saveAccount(me, null, a),
});
const AccountChange = z.object({ id, input: AccountInput });
const accountUpdate = defineAction({
  code: "finance.account.update",
  operation: "update",
  permission: "accounts.close",
  schema: AccountChange,
  describe: async (me, p) => {
    const cur = (await listAccounts(me.orgId)).find((a) => a.id === p.id) ?? notFound("Account");
    return { title: `Change account: ${cur.code} ${cur.name}`, ref: `account:${p.id}`, before: accountSnap(cur), after: accountSnap(p.input) };
  },
  apply: async (me, p) => saveAccount(me, p.id, p.input),
});

const Lock = z.object({ upTo: z.string().nullable() });
const booksLock = defineAction({
  code: "finance.books.unlock",
  operation: "unlock",
  permission: "accounts.close",
  schema: Lock,
  reasonRequired: true,
  // locking (or locking further) protects the books; only opening locked days needs approval
  needed: async (me, p) => {
    const cur = await lockedUpTo(await getDb(), me.orgId);
    return cur !== null && (p.upTo === null || p.upTo < cur);
  },
  describe: async (me, p) => {
    const cur = await lockedUpTo(await getDb(), me.orgId);
    return { title: p.upTo ? `Unlock the books after ${p.upTo}` : "Unlock all closed periods", ref: "books:lock", before: { "Locked up to": cur }, after: { "Locked up to": p.upTo } };
  },
  apply: async (me, p) => setLock(me, p.upTo),
});

const Reverse = z.object({ id, reason: z.string().trim().min(3, "Give a reason").max(200) });
const voucherReverse = defineAction({
  code: "finance.voucher.reverse",
  operation: "reverse",
  permission: "accounts.post",
  schema: Reverse,
  describe: async (me, p) => {
    const [v] = await listVouchers(me.orgId, { from: "", to: "", id: p.id });
    if (!v) notFound("Voucher");
    if (v.source !== "manual") throw new ApiError(409, "automatic", "This entry was made automatically — correct the sales day, receipt or stock record instead");
    return {
      title: `Cancel entry ${v.voucherNo} (${v.date})`,
      ref: `voucher:${p.id}`,
      before: { Entry: v.voucherNo, Date: v.date, Narration: v.narration, Party: v.partyName, Cancelled: yes(v.reversedById !== null) },
      after: { Entry: v.voucherNo, Date: v.date, Narration: v.narration, Party: v.partyName, Cancelled: "Yes — a mirror entry is posted" },
    };
  },
  apply: async (me, p) => (await getDb()).transaction((tx) => reverse(tx, me, p.id, p.reason)),
});

// ---------------- submitted transactions ----------------

const Day = z.object({ date: z.string() });
const salesReopen = defineAction({
  code: "sales.day.reopen",
  operation: "reopen",
  permission: "sales.reopen",
  schema: Day,
  reasonRequired: true,
  describe: async (me, p) => {
    const d = await getDay(me, p.date);
    if (d.status !== "closed") throw new ApiError(409, "not_closed", "This day is not closed");
    const snap: Snapshot = { Day: d.saleDate, Document: d.docNo, Status: "Closed", "Closed by": d.closedBy, Products: d.lines.length };
    return { title: `Reopen daily sales of ${d.saleDate} (stock put back, takings withdrawn)`, ref: `sales-day:${p.date}`, before: snap, after: { ...snap, Status: "Open (can be corrected)", "Closed by": null } };
  },
  apply: async (me, p) => (await getDb()).transaction((tx) => reopenDay(tx, me, p.date)),
});

const sheetReopen = defineAction({
  code: "planning.sheet.reopen",
  operation: "reopen",
  permission: "projections.edit",
  schema: ById,
  reasonRequired: true,
  describe: async (me, p) => {
    const { sheet } = await getSheetById(me.orgId, p.id);
    if (sheet.status !== "submitted") throw new ApiError(409, "not_submitted", "This month is not submitted");
    const snap: Snapshot = { Month: sheet.period, Status: "Submitted", "Submitted by": sheet.submittedBy };
    return { title: `Reopen the ${sheet.period} projection for corrections`, ref: `sheet:${p.id}`, before: snap, after: { ...snap, Status: "Draft (can be corrected)", "Submitted by": null } };
  },
  apply: async (me, p) => ({ sheet: await reopenSheet(me, p.id) }),
});

async function poSnap(me: Actor, poId: number) {
  const [po, m] = await Promise.all([getPo(me, poId), itemsForAdmin(me)]);
  const snap: Snapshot = {
    Order: po.poNo,
    Vendor: nameIn(m.suppliers, po.supplierId),
    Status: po.status,
    "Expected on": po.expectedDate,
    Notes: po.notes,
    Lines: po.lines.map((l) => `${m.items.find((i) => i.id === l.itemId)?.name ?? `#${l.itemId}`} ${l.qty}`).join(", "),
  };
  return { po, snap };
}
const PoChange = z.object({ id, input: PoInput });
const poUpdate = defineAction({
  code: "procurement.po.update",
  operation: "update",
  permission: "purchases.edit",
  schema: PoChange,
  needed: async (me, p) => (await getPo(me, p.id)).status !== "draft",
  describe: async (me, p) => {
    const { po, snap } = await poSnap(me, p.id);
    return { title: `Change sent order ${po.poNo}`, ref: `po:${p.id}`, before: snap, after: { ...snap, "Expected on": p.input.expectedDate ?? null, Notes: p.input.notes ?? null } };
  },
  apply: async (me, p) => ({ order: await updatePo(me, p.id, p.input) }),
});
const PoStatusChange = z.object({ id, action: z.enum(["ordered", "cancel", "close", "delete"]) });
const PO_VERB = { cancel: ["Cancel", "cancelled"], close: ["Close (no more deliveries)", "received"], ordered: ["Send", "ordered"], delete: ["Delete", "deleted"] } as const;
const poStatus = defineAction({
  code: "procurement.po.status",
  operation: "update",
  permission: "purchases.edit",
  schema: PoStatusChange,
  // sending a draft is the final submission itself; drafts can be deleted freely
  needed: async (me, p) => (p.action === "cancel" || p.action === "close") && (await getPo(me, p.id)).status !== "draft",
  describe: async (me, p) => {
    const { po, snap } = await poSnap(me, p.id);
    return { title: `${PO_VERB[p.action][0]} order ${po.poNo}`, ref: `po:${p.id}`, before: snap, after: { ...snap, Status: PO_VERB[p.action][1] } };
  },
  apply: async (me, p) => ({ order: await poAction(me, p.id, p.action) }),
});

// ---------------- stock ----------------

/**
 * A shop's staff mark stock damaged or given free: it waits for the owner's OK (the owner's own
 * apply at once). Who asked is kept on the stock entry.
 */
/** who asked: their name to show, and their (unique) username to tell them apart from whoever applies it */
const Damaged = IssueInput.extend({ by: z.string().max(80), byUser: z.string().max(80) });
const stockDamaged = defineAction({
  code: "inventory.damaged",
  operation: "other",
  permission: "inventory.move",
  schema: Damaged,
  ownerAsks: true,
  describe: async (me, p) => {
    const it = (await itemsForAdmin(me)).items.find((i) => i.id === p.itemId) ?? notFound("Product");
    const qty = `${p.qty} ${it.unit}`;
    // nothing is "before": stock moves all day, and the entry is new
    // the same ask twice (a second tap) waits once
    return { title: `Damaged / given free: ${qty} ${it.name}`, ref: `damaged:${p.itemId}:${p.date}:${p.qty}:${p.byUser}`, before: null, after: { Product: it.name, Quantity: p.qty, Unit: it.unit, Date: p.date, Reason: p.note ?? null, "Asked by": p.by } };
  },
  apply: async (me, p) =>
    (await getDb()).transaction((tx) => issue(tx, me, { itemId: p.itemId, qty: p.qty, date: p.date, note: [p.note, p.byUser !== me.username ? `asked by ${p.by}` : null].filter(Boolean).join(" - ") || null })),
});

export const CONTROLLED = {
  stockDamaged,
  productSave,
  itemCreate,
  itemUpdate,
  itemDelete,
  itemReorder,
  unitCreate,
  unitUpdate,
  categoryCreate,
  categoryUpdate,
  categoryDelete,
  storageCreate,
  storageUpdate,
  vendorCreate,
  vendorUpdate,
  clientCreate,
  clientUpdate,
  dueCancel,
  dueDateChange,
  priceRevise,
  priceWithdraw,
  bomActivate,
  bomRetire,
  bomDelete,
  accountCreate,
  accountUpdate,
  booksLock,
  voucherReverse,
  salesReopen,
  sheetReopen,
  poUpdate,
  poStatus,
};

/** Approval replays a stored request through its action, found by code. */
export const ACTIONS = registry(Object.values(CONTROLLED) as never[]);

/** Route helper: do the change now (final authority / not needed) or send it for approval (202). */
export const controlled = <P>(req: Request, me: Actor, action: Action<P>, payload: P, reason?: string | null) =>
  submit(me, action, payload, { reason, key: idempotencyKey(req) });
