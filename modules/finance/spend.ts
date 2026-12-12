import "server-only";
import { z } from "zod";
import type { Actor } from "@/modules/identity";
import { amount, ApiError, day, getDb, optionalText, type Tx } from "@/modules/platform";
import { r2 } from "@/modules/platform/client";
import { listVouchers, vendorOutstanding } from "./books";
import { accountMap } from "./ledger";
import { postMoney } from "./money";
import { SPEND_CATEGORIES } from "./spend-kinds";
import type { SpendDTO, SpendEntryDTO } from "./types";

/**
 * Money spent, the way a shop owner thinks of it: paid a vendor, or spent on running the shop
 * (bottles, transport, rent…), in cash or online. Each is one payment voucher in the books, so
 * profit, what is owed to vendors and the cash / bank balances follow without anything else to do.
 */

const CASH_KEY = { cash: "cash_counter", online: "bank" } as const;

export const SpendInput = z
  .object({
    date: day,
    /** paid a vendor (what was bought on credit) */
    vendorId: z.number().int().positive().nullish(),
    /** or a running cost: one of SPEND_CATEGORIES */
    category: z.string().nullish(),
    amount,
    paidBy: z.enum(["cash", "online"]),
    note: optionalText(300),
  })
  .superRefine((v, ctx) => {
    if (!v.vendorId && !v.category) ctx.addIssue({ code: "custom", message: "Pick what the money was for", path: ["category"] });
    if (v.vendorId && v.category) ctx.addIssue({ code: "custom", message: "Pick a vendor or a cost, not both", path: ["category"] });
    if (v.category && !SPEND_CATEGORIES.some((c) => c.code === v.category)) ctx.addIssue({ code: "custom", message: "Pick what the money was for", path: ["category"] });
  });

export async function recordSpend(tx: Tx, me: Actor, input: z.infer<typeof SpendInput>): Promise<{ id: number; voucherNo: string }> {
  const { byKey, byId } = await accountMap(tx, me.orgId);
  const cash = byKey.get(CASH_KEY[input.paidBy]);
  if (!cash) throw new ApiError(422, "no_cash_account", "This business has no cash or bank account in its books");
  const label = SPEND_CATEGORIES.find((c) => c.code === input.category)?.label;
  const account = input.category ? [...byId.values()].find((a) => a.code === input.category) : undefined;
  if (input.category && !account) throw new ApiError(422, "no_account", "This business has no account for that cost yet");
  return postMoney(tx, me, {
    kind: "payment",
    date: input.date,
    cashAccountId: cash.id,
    accountId: account?.id ?? null,
    supplierId: input.vendorId ?? null,
    amount: input.amount,
    narration: input.note || label || "Paid to vendor",
    partyName: null,
    instrumentRef: null,
  });
}

/** A month of money spent, newest first, with what is still owed to each vendor today. */
export async function spendOverview(me: Actor, month: string, today: string): Promise<SpendDTO> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new ApiError(400, "bad_month", "Use YYYY-MM");
  const from = `${month}-01`;
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  const to = end.toISOString().slice(0, 10);
  const [vouchers, owed, { byId }] = await Promise.all([listVouchers(me.orgId, { from, to }), vendorOutstanding(me.orgId, today), accountMap(await getDb(), me.orgId)]);
  const entries: SpendEntryDTO[] = vouchers
    .filter((v) => v.type === "payment" && v.reversesId === null)
    .map((v) => {
      const out = v.lines.find((l) => l.credit > 0 && byId.get(l.accountId)?.isCash);
      const to = v.lines.find((l) => l.debit > 0);
      const vendor = to?.supplier ?? null;
      return {
        id: v.id,
        voucherNo: v.voucherNo,
        date: v.date,
        vendor,
        category: vendor ? null : (to?.code ?? null),
        amount: v.total,
        paidBy: byId.get(out?.accountId ?? 0)?.systemKey === "bank" ? "online" : "cash",
        note: v.narration,
        fromStock: v.source === "grn_paid",
        canUndo: v.source === "manual" && v.reversedById === null,
        cancelled: v.reversedById !== null,
      } satisfies SpendEntryDTO;
    })
    .reverse();
  const live = entries.filter((e) => !e.cancelled);
  return {
    from,
    to,
    entries,
    runningCosts: r2(live.filter((e) => !e.vendor).reduce((s, e) => s + e.amount, 0)),
    paidToVendors: r2(live.filter((e) => e.vendor).reduce((s, e) => s + e.amount, 0)),
    owed: owed.filter((o) => o.balance > 0).map((o) => ({ supplierId: o.supplierId, name: o.name, owed: o.balance })),
  };
}
