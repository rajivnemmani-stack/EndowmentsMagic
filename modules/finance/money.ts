import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Actor } from "@/modules/identity";
import { suppliers } from "@/modules/parties/schema";
import { amount, ApiError, optionalText, pan, type Tx } from "@/modules/platform";
import { accountMap, post, type PostLine } from "./ledger";

/** The four money forms: received, paid, cash ↔ bank, adjustment. Each makes one voucher. */

export const MoneyInput = z.discriminatedUnion("kind", [
  /** money received into cash / bank, against an income (or any) account */
  z.object({ kind: z.literal("receipt"), date: z.string(), cashAccountId: z.number().int(), accountId: z.number().int(), amount, narration: z.string().trim().min(1, "Say what it was for").max(300), partyName: optionalText(120), partyPan: pan, instrumentRef: optionalText(60) }),
  /** money paid out of cash / bank: to a vendor (supplierId) or for an expense account */
  z.object({ kind: z.literal("payment"), date: z.string(), cashAccountId: z.number().int(), accountId: z.number().int().nullish(), supplierId: z.number().int().nullish(), amount, narration: z.string().trim().min(1, "Say what it was for").max(300), partyName: optionalText(120), instrumentRef: optionalText(60) }),
  /** cash deposited into bank / withdrawn / moved between cash accounts */
  z.object({ kind: z.literal("contra"), date: z.string(), fromAccountId: z.number().int(), toAccountId: z.number().int(), amount, narration: z.string().trim().max(300).default(""), instrumentRef: optionalText(60) }),
  /** accountant's adjustment: any balanced lines */
  z.object({
    kind: z.literal("journal"),
    date: z.string(),
    narration: z.string().trim().min(1, "Explain the adjustment").max(300),
    lines: z.array(z.object({ accountId: z.number().int(), debit: z.number().min(0).default(0), credit: z.number().min(0).default(0), supplierId: z.number().int().nullish(), note: optionalText(200) })).min(2).max(50),
  }),
]);

export async function postMoney(tx: Tx, me: Actor, input: z.infer<typeof MoneyInput>) {
  const { byId } = await accountMap(tx, me.orgId);
  const cash = (id: number) => {
    const acc = byId.get(id);
    if (!acc?.isCash) throw new ApiError(422, "bad_cash", "Pick a cash or bank account");
    return acc;
  };
  if (input.kind === "receipt") {
    cash(input.cashAccountId);
    if (byId.get(input.accountId)?.isCash) throw new ApiError(422, "use_contra", "Moving money between cash and bank is a “Cash ↔ bank” entry");
    return post(tx, me, {
      type: "receipt", date: input.date, narration: input.narration, partyName: input.partyName, partyPan: input.partyPan, instrumentRef: input.instrumentRef,
      lines: [{ accountId: input.cashAccountId, debit: input.amount }, { accountId: input.accountId, credit: input.amount }],
    });
  }
  if (input.kind === "payment") {
    cash(input.cashAccountId);
    let other: PostLine;
    let party = input.partyName;
    if (input.supplierId) {
      const [s] = await tx.select().from(suppliers).where(and(eq(suppliers.id, input.supplierId), eq(suppliers.orgId, me.orgId)));
      if (!s) throw new ApiError(422, "bad_vendor", "Vendor not found");
      other = { key: "creditors", debit: input.amount, supplierId: s.id };
      party = party ?? s.name;
    } else {
      if (!input.accountId || byId.get(input.accountId)?.isCash) throw new ApiError(422, "bad_account", "Pick what the money was spent on");
      other = { accountId: input.accountId, debit: input.amount };
    }
    return post(tx, me, { type: "payment", date: input.date, narration: input.narration, partyName: party, instrumentRef: input.instrumentRef, lines: [other, { accountId: input.cashAccountId, credit: input.amount }] });
  }
  if (input.kind === "contra") {
    const from = cash(input.fromAccountId);
    const to = cash(input.toAccountId);
    if (from.id === to.id) throw new ApiError(422, "same", "Pick two different accounts");
    return post(tx, me, { type: "contra", date: input.date, narration: input.narration || `${from.name} → ${to.name}`, instrumentRef: input.instrumentRef, lines: [{ accountId: to.id, debit: input.amount }, { accountId: from.id, credit: input.amount }] });
  }
  return post(tx, me, { type: "journal", date: input.date, narration: input.narration, lines: input.lines });
}
