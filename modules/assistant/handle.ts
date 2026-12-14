import "server-only";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { createBill, customerStatement, getBill, ratesForClient, recordResellerSale, tradeSummary } from "@/modules/billing";
import { billMessage } from "@/modules/billing/client";
import { listItems } from "@/modules/catalog";
import { matchItem } from "@/modules/catalog/client";
import { listAccounts } from "@/modules/finance";
import { actorFor, type Actor, usersByPhone, usersWithPhone } from "@/modules/identity";
import { stockOverview } from "@/modules/inventory";
import { queueMessage, setInboundOutcome } from "@/modules/messaging";
import { findClientByPhone, listClients } from "@/modules/parties";
import { creditScores, receiveFromCustomer, setPromise } from "@/modules/payments";
import { ApiError, getDb, getOrg } from "@/modules/platform";
import { organizations, tenants } from "@/modules/platform/schema";
import { formatRupees, q3, r2, todayIST } from "@/modules/platform/client";
import { assistantDrafts } from "./schema";
import { bestName, type ItemLine, parseCustomer, parseOwner } from "./parse";

/**
 * What happens to a WhatsApp message that reaches the business number.
 *
 *  From the owner or staff (their phone is on their user): commands. Anything that changes
 *  stock, bills or money becomes a draft that is read back to them and only saved after YES,
 *  with exactly the permissions they have on screen.
 *  From a customer: promises ("Ok anna tuesday") pause reminders until that day, STOP switches
 *  them off, "sent on gpay" is passed to the owner to confirm, auto-replies are ignored.
 *  From a reseller: "sold 5 doz rosewater to Lakshmi Stores, Guntur @90" is noted.
 *  Everything else is forwarded to the owner, never guessed.
 */

/** "Tue 8 Dec" */
const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

const HELP = [
  "I can do these. Write like you always do:",
  "",
  "Bill (customer on the first line):",
  "Ramesh",
  "10 doz Rosewater 84*10=840",
  "5 doz Gangajal",
  "",
  "Money received: received 2000 from Ramesh",
  "All of it: received payment from Ramesh",
  "A day they told you: Ramesh will pay tuesday",
  "Who owes: dues   or   Ramesh dues",
  "Stock: stock",
  "Sales and profit: today   or   profit",
  "",
  "I read it back first. Reply YES to save, NO to drop it.",
].join("\n");

type BillDraft = { kind: "bill"; clientId: number; billDate: string; lines: { itemId: number; qty: number; rate: number | null }[]; /** what the draft said: the total, their advance free for it (after older dues), what it pays */ total?: number; advanceFree?: number; fromAdvance?: number };
type PaymentDraft = { kind: "payment"; clientId: number; amount: number; paidOn: string; cashAccountId: number; balanceWas?: number };
type Draft = BillDraft | PaymentDraft;

async function reply(orgId: number | null, to: string, body: string, ref?: string) {
  await queueMessage(await getDb(), { orgId, channel: "whatsapp", to, body, ref: ref ?? null });
}

/** Entities that run the trade features, for matching senders. */
async function tradeOrgs(): Promise<number[]> {
  const db = await getDb();
  const rows = await db.select({ id: organizations.id, modules: tenants.modules, status: tenants.status }).from(organizations).innerJoin(tenants, eq(tenants.id, organizations.tenantId));
  return rows.filter((r) => r.status === "active" && r.modules.includes("billing")).map((r) => r.id);
}

/** Owners of an entity: whoever can make bills there and has a phone, to be told about customers' messages. */
async function ownerPhones(orgId: number): Promise<string[]> {
  const out: string[] = [];
  for (const u of await usersWithPhone(orgId)) {
    const a = await actorFor(u.userId, orgId);
    if (a?.permissions.has("billing.edit")) out.push(u.phone);
  }
  return out;
}

export async function handleInbound(m: { inboxId: number; from: string; body: string }): Promise<string> {
  const today = todayIST();
  const orgs = await tradeOrgs();
  // 1. a user of one of the businesses
  for (const u of await usersByPhone(m.from)) {
    const orgId = u.orgIds.find((o) => orgs.includes(o));
    if (orgId === undefined) continue;
    const me = await actorFor(u.userId, orgId);
    if (!me) continue;
    const outcome = await ownerMessage(me, m, today);
    await setInboundOutcome(m.inboxId, outcome, orgId);
    return outcome;
  }
  // 2. a customer or reseller
  const db = await getDb();
  for (const orgId of orgs) {
    const c = await findClientByPhone(db, orgId, m.from);
    if (!c) continue;
    const outcome = await customerMessage(orgId, c, m, today);
    await setInboundOutcome(m.inboxId, outcome, orgId);
    return outcome;
  }
  await setInboundOutcome(m.inboxId, "unknown sender: ignored");
  return "unknown sender: ignored";
}

// ---------------------------------------------------------------- owner

async function ownerMessage(me: Actor, m: { inboxId: number; from: string; body: string }, today: string): Promise<string> {
  const c = parseOwner(m.body, today);
  const say = (text: string) => reply(me.orgId, m.from, text);
  const db = await getDb();
  const pending = async () =>
    (
      await db
        .select()
        .from(assistantDrafts)
        .where(and(eq(assistantDrafts.phone, m.from), eq(assistantDrafts.orgId, me.orgId), eq(assistantDrafts.status, "pending"), gt(assistantDrafts.createdAt, sql`now() - interval '24 hours'`)))
        .orderBy(desc(assistantDrafts.id))
        .limit(1)
    )[0];

  switch (c.kind) {
    case "help":
    case "unknown":
      await say(c.kind === "unknown" ? `Sorry, I did not understand that.\n\n${HELP}` : HELP);
      return c.kind === "help" ? "help sent" : "not understood: help sent";
    case "no": {
      const d = await pending();
      if (!d) return (await say("Nothing waiting."), "no draft");
      await db.update(assistantDrafts).set({ status: "cancelled", decidedAt: sql`now()` }).where(eq(assistantDrafts.id, d.id));
      await say("Dropped. Nothing saved.");
      return `draft ${d.id} cancelled`;
    }
    case "yes": {
      const d = await pending();
      if (!d) return (await say("Nothing waiting to save."), "no draft");
      try {
        const result = await confirmDraft(me, d.payload as Draft);
        await db.update(assistantDrafts).set({ status: "confirmed", result, decidedAt: sql`now()` }).where(eq(assistantDrafts.id, d.id));
        await say(result);
        return `draft ${d.id} saved: ${result.split("\n")[0]}`;
      } catch (e) {
        const msg = e instanceof ApiError ? e.message : "Something went wrong; nothing was saved.";
        if (!(e instanceof ApiError)) console.error("[assistant] confirm failed", e);
        await db.update(assistantDrafts).set({ status: "failed", result: msg, decidedAt: sql`now()` }).where(eq(assistantDrafts.id, d.id));
        await say(`Not saved: ${msg}`);
        return `draft ${d.id} failed: ${msg}`;
      }
    }
    case "stock": {
      if (!me.permissions.has("inventory.view")) return (await say("You can't see stock."), "denied");
      const [rows, items] = await Promise.all([stockOverview(me, "finished_good"), listItems(me.orgId, { type: "finished_good" })]);
      const name = new Map(items.map((i) => [i.id, `${i.name} (${i.unit})`]));
      const lines = rows.map((r) => `${name.get(r.itemId) ?? r.itemId}: ${r.onHand}${r.expired ? ` (+${r.expired} expired)` : ""}`);
      await say(lines.length ? `Stock now:\n${lines.join("\n")}` : "No products set up yet.");
      return "stock sent";
    }
    case "summary": {
      const from = c.period === "today" ? today : `${today.slice(0, 7)}-01`;
      const s = await tradeSummary(me.orgId, from, today, today);
      await say(
        [
          c.period === "today" ? `Today, ${nice(today)}` : `This month (from ${nice(from)})`,
          `Sales ${formatRupees(s.sales)} (${s.billCount} ${s.billCount === 1 ? "bill" : "bills"})`,
          `Cost of goods ${formatRupees(s.costOfGoods)}`,
          `Expenses ${formatRupees(s.expenses)}`,
          `Profit ${formatRupees(s.profit)}`,
          `Received ${formatRupees(s.received)}`,
          `Customers owe ${formatRupees(s.toReceive)} (late ${formatRupees(s.overdue)})`,
        ].join("\n"),
      );
      return "summary sent";
    }
    case "dues": {
      if (!me.permissions.has("payments.view")) return (await say("You can't see dues."), "denied");
      const scores = await creditScores(me.orgId, today);
      const tag = (id: number) => {
        const g = scores.get(id);
        return !g || g.grade === "new" ? "" : ` [${g.grade}${g.now === "very_late" ? ", very late" : ""}]`;
      };
      if (!c.who) {
        const s = await tradeSummary(me.orgId, today, today, today);
        const top = s.customers.slice(0, 15).map((x) => `${x.name}${tag(x.clientId)}: ${formatRupees(x.balance)}${x.promisedOn ? ` (promised ${nice(x.promisedOn)})` : ""}`);
        await say(top.length ? `Customers owe ${formatRupees(s.toReceive)}:\n${top.join("\n")}` : "Nobody owes anything.");
        return "dues sent";
      }
      const who = await pickClient(me, c.who, m.from);
      if (!who) return "customer unclear";
      const st = await customerStatement(me.orgId, who.id);
      const lines = st.open.map((o) => `${o.old ? "Old balance" : `${o.billNo} (${nice(o.billDate)})`}: ${formatRupees(o.balance)}${o.promisedOn ? `, promised ${nice(o.promisedOn)}` : ""}`);
      const g = scores.get(who.id);
      const grade = g && g.grade !== "new" ? `\nReliability ${g.grade} (${g.score}/100)${g.reasons.length ? `: ${g.reasons.join(", ")}` : ""}` : "";
      await say(st.open.length ? `${who.name} owes ${formatRupees(st.balance)}${grade}\n${lines.join("\n")}` : `${who.name} ${standing(st)}.${grade}`);
      return "statement sent";
    }
    case "payment": {
      if (!me.permissions.has("payments.edit")) return (await say("You can't record payments."), "denied");
      const who = await pickClient(me, c.who, m.from);
      if (!who) return "customer unclear";
      const cash = (await listAccounts(me.orgId)).find((a) => a.isCash && a.active);
      if (!cash) return (await say("No cash account is set up."), "no cash account");
      const st = await customerStatement(me.orgId, who.id);
      const owed = Math.max(st.balance, 0);
      // nothing owed and no amount: nothing to guess (money paid ahead needs its amount)
      if (owed <= 0 && c.amount === null) return (await say(`${who.name} ${standing(st)}. To keep money as their advance, say the amount, e.g. "${who.name} paid 500".`), "nothing owed");
      const amount = c.amount ?? owed;
      const extra = Math.round((amount - owed) * 100) / 100;
      const payload: PaymentDraft = { kind: "payment", clientId: who.id, amount, paidOn: today, cashAccountId: cash.id, balanceWas: st.balance };
      const summary =
        extra > 0
          ? `Received ${formatRupees(amount)} from ${who.name} (${cash.name}).\n${owed > 0 ? `${formatRupees(owed)} clears what they owe; the other ` : "They owe nothing, so all "}${formatRupees(extra)} is kept as their advance, for their next bill.\n\nReply YES to save, NO to drop.`
          : amount >= owed
            ? `Received ${formatRupees(amount)} from ${who.name} (${cash.name}): all ${st.open.length === 1 ? "of their bill" : `${st.open.length} bills`} cleared.\n\nReply YES to save, NO to drop.`
            : `Received ${formatRupees(amount)} from ${who.name} (${cash.name}), oldest bills first.\nThey will owe ${formatRupees(owed - amount)}.\n\nReply YES to save, NO to drop.`;
      await saveDraft(me, m, payload, summary);
      return "payment draft";
    }
    case "promise": {
      if (!me.permissions.has("payments.edit")) return (await say("You can't change dues."), "denied");
      const who = await pickClient(me, c.who, m.from);
      if (!who) return "customer unclear";
      const r = await setPromise(db, me.orgId, who.id, c.on, { source: "owner", by: me.username, today });
      if (!r.bills) return (await say(`${who.name} owes nothing.`), "nothing owed");
      const gap = (await getOrg(me.orgId)).settings.reminders?.everyDays ?? 3;
      await say(`Ok. I will ask ${who.name} for ${formatRupees(r.owed)} on ${nice(c.on)}, then every ${gap} days until it is paid.`);
      return `promise ${c.on} (owner)`;
    }
    case "bill": {
      if (!me.permissions.has("billing.edit")) return (await say("You can't make bills."), "denied");
      const who = await pickClient(me, c.who, m.from);
      if (!who) return "customer unclear";
      const [items, rates] = await Promise.all([listItems(me.orgId, { type: "finished_good" }), ratesForClient(db, me.orgId, who.id, today)]);
      const lines: BillDraft["lines"] = [];
      const shown: { name: string; qty: number; unit: string; rate: number }[] = [];
      const problems: string[] = [];
      for (const l of c.lines as ItemLine[]) {
        const hit = matchItem(l.text, items);
        if (!hit) {
          problems.push(`"${l.text}" is not one of your products (${items.map((i) => i.name).join(", ")})`);
          continue;
        }
        const rate = l.rate ?? rates[hit.item.id];
        if (rate === undefined) problems.push(`No price for ${hit.item.name}: write it like ${hit.item.name} 84*${l.qty}`);
        lines.push({ itemId: hit.item.id, qty: l.qty, rate: l.rate });
        shown.push({ name: hit.item.name, qty: l.qty, unit: hit.item.unit, rate: rate ?? 0 });
      }
      if (problems.length) return (await say(`Can't make this bill:\n${problems.join("\n")}`), "bill problems");
      // worked out as the saved bill is (qty to 3 places, rate and total to 2)
      const total = r2(shown.reduce((s, x) => s + q3(x.qty) * r2(x.rate), 0));
      const st = await customerStatement(me.orgId, who.id);
      // what he confirms is what is saved: money they paid ahead pays it first
      // their advance pays older open dues first, oldest first (as applyAdvances does), then this bill
      let advance = st.advance;
      const earlier = st.open
        .map((o) => {
          const used = Math.min(advance, o.balance);
          advance = r2(advance - used);
          return r2(o.balance - used);
        })
        .filter((b) => b > 0);
      const fromAdvance = r2(Math.min(total, advance));
      const preview = billMessage({ lines: shown, total, fromAdvance, advanceLeft: r2(advance - fromAdvance) }, earlier).replace(/\n\n?(?:Please make payment|Nothing to pay\. Thank you!)$/, "");
      const summary = `Bill to ${who.name}:\n${preview}\n\nReply YES to save${who.phone && who.whatsappOptIn ? " and send it to them" : ""}, NO to drop.`;
      await saveDraft(me, m, { kind: "bill", clientId: who.id, billDate: today, lines, total, advanceFree: advance, fromAdvance }, summary);
      return "bill draft";
    }
  }
}

async function saveDraft(me: Actor, m: { inboxId: number; from: string }, payload: Draft, summary: string) {
  const db = await getDb();
  // a new draft replaces one still waiting
  await db.update(assistantDrafts).set({ status: "cancelled", decidedAt: sql`now()` }).where(and(eq(assistantDrafts.phone, m.from), eq(assistantDrafts.orgId, me.orgId), eq(assistantDrafts.status, "pending")));
  await db.insert(assistantDrafts).values({ orgId: me.orgId, userId: me.id, phone: m.from, kind: payload.kind, payload, summary, inboxId: m.inboxId });
  await reply(me.orgId, m.from, summary);
}

/** One customer for a name; otherwise ask which. */
async function pickClient(me: Actor, name: string, phone: string) {
  const all = (await listClients(me.orgId)).filter((c) => c.active);
  const { match, candidates } = bestName(name, all);
  if (match) return match;
  await reply(me.orgId, phone, candidates.length ? `Which ${name}?\n${candidates.map((c) => c.name).join("\n")}\n\nSend again with the full name.` : `No customer called "${name}". Add them in the app first (Customers).`);
  return null;
}

async function confirmDraft(me: Actor, d: Draft): Promise<string> {
  const db = await getDb();
  if (d.kind === "bill") {
    // he doesn't always know his stock: the bill goes through, with a word about what was short
    const r = await db.transaction((tx) => createBill(tx, me, { clientId: d.clientId, billDate: d.billDate, dueDate: null, lines: d.lines, notes: null, allowShort: true }, "whatsapp"));
    const shortNote = r.short.map((s) => `\nNote: only ${s.had} ${s.unit} of ${s.name} was in stock. Stock shows below zero until you add what you bought.`).join("");
    const st = await customerStatement(me.orgId, d.clientId);
    const client = (await listClients(me.orgId)).find((x) => x.id === d.clientId);
    // something changed between the draft and his YES: say what really happened (not guessing why)
    const totalNote = d.total !== undefined && Math.abs(r.total - d.total) > 0.001 ? `\nNote: the bill came to ${formatRupees(r.total)}. The draft said ${formatRupees(d.total)}.` : "";
    // the advance part, against what the draft's advance would pay on this total
    const expected = d.advanceFree !== undefined ? r2(Math.min(r.total, d.advanceFree)) : d.fromAdvance;
    const advNote =
      expected !== undefined && Math.abs(r.fromAdvance - expected) > 0.001
        ? `\nNote: their advance paid ${formatRupees(r.fromAdvance)} of this bill${d.fromAdvance !== undefined ? `. The draft said ${formatRupees(d.fromAdvance)}` : ""}.`
        : "";
    let sent = "";
    if (client?.phone && client.whatsappOptIn) {
      const saved = await getBill(me.orgId, r.id);
      const earlier = st.open.filter((o) => o.billNo !== r.docNo).map((o) => o.balance);
      await queueMessage(db, {
        orgId: me.orgId,
        channel: "whatsapp",
        to: client.phone,
        toName: client.name,
        body: billMessage({ lines: saved.lines, total: r.total, docNo: r.docNo, fromAdvance: saved.fromAdvance, advanceLeft: st.advance }, earlier),
        template: process.env.WHATSAPP_BILL_TEMPLATE || null,
        templateParams: process.env.WHATSAPP_BILL_TEMPLATE ? [client.name, r.docNo, String(r.total), String(Math.max(st.balance, 0))] : null,
        ref: r.docNo,
        dedupeKey: `bill:${me.orgId}:${r.docNo}`,
      });
      sent = `\nSent to ${client.name}.`;
    }
    return `Saved ${r.docNo}: ${formatRupees(r.total)}.\n${st.client.name} now ${standing(st)}.${sent}${shortNote}${totalNote}${advNote}`;
  }
  const r = await db.transaction((tx) => receiveFromCustomer(tx, me, { clientId: d.clientId, paidOn: d.paidOn, amount: d.amount, cashAccountId: d.cashAccountId, instrumentRef: null, dueIds: null, balanceWas: d.balanceWas ?? null }));
  const st = await customerStatement(me.orgId, d.clientId);
  const parts = [...r.applied.map((a) => `${a.old ? "Old balance" : a.docNo} ${formatRupees(a.amount)}`), ...(r.advance ? [`${formatRupees(r.advance.amount)} kept as their advance`] : [])];
  return `Saved ${formatRupees(d.amount)} from ${st.client.name}: ${parts.join(", ")}.\n${st.client.name} now ${standing(st)}.`;
}

/** "owes ₹500", "has ₹200 paid ahead" or "owes nothing". */
function standing(st: { balance: number; advance: number }): string {
  if (st.balance > 0) return `owes ${formatRupees(st.balance)}`;
  if (st.advance > 0) return `has ${formatRupees(st.advance)} paid ahead (used by their next bill)`;
  return "owes nothing";
}

// ---------------------------------------------------------------- customers

async function customerMessage(orgId: number, c: { id: number; name: string; isReseller: boolean }, m: { inboxId: number; from: string; body: string }, today: string): Promise<string> {
  const p = parseCustomer(m.body, today, c.isReseller);
  const owners = await ownerPhones(orgId);
  const tellOwner = (text: string) => Promise.all(owners.map((o) => reply(orgId, o, text)));
  const db = await getDb();
  switch (p.kind) {
    case "auto_reply":
      return "auto-reply: ignored";
    case "promise": {
      const { bills, owed } = await setPromise(db, orgId, c.id, p.on, { source: "customer", by: `whatsapp:${m.from}`, today });
      if (!bills) return (await tellOwner(`${c.name}: "${m.body}"`), "promise but nothing owed: forwarded");
      await reply(orgId, m.from, `Ok, noted for ${nice(p.on)}. Thank you.`);
      await tellOwner(`${c.name} said they will pay on ${nice(p.on)} (${formatRupees(owed)}). Reminders paused till then.\n"${m.body}"`);
      return `promise ${p.on}`;
    }
    case "paid_claim":
      await tellOwner(`${c.name} says they paid:\n"${m.body}"\n\nWhen the money is in, reply:\npaid ${c.name} <amount>`);
      return "payment claim: owner told";
    case "reseller_sale": {
      const items = await listItems(orgId, { type: "finished_good" });
      const hit = matchItem(p.sale.text, items);
      await recordResellerSale(db, orgId, `whatsapp:${m.from}`, { resellerId: c.id, soldOn: today, buyerName: p.sale.buyer, place: p.sale.place, itemId: hit?.item.id ?? null, itemText: hit ? null : p.sale.text, qty: p.sale.qty, rate: p.sale.rate }, "whatsapp");
      await reply(orgId, m.from, `Noted: ${p.sale.qty}${hit ? ` ${hit.item.unit}` : ""} ${hit?.item.name ?? p.sale.text} to ${p.sale.buyer}${p.sale.place ? `, ${p.sale.place}` : ""}. Thank you.`);
      return "reseller sale noted";
    }
    case "other":
      await tellOwner(`${c.name}: "${m.body}"`);
      return "forwarded to owner";
  }
}
