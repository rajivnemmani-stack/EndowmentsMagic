import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import type { Tx } from "@/modules/platform";
import type { DomainEvent, EventContext, StockValue } from "@/modules/platform/client";
import { post, reverse, type PostLine } from "./ledger";
import { vouchers } from "./schema";

/**
 * Automatic entries: how each business event lands in the books. Operations don't know about
 * accounting; they publish facts and these rules post them (in the same transaction).
 * Already-happened activity is posted on its own date even inside a locked period.
 */
const AUTO = { ignoreLock: true } as const;

export async function onEvent(tx: Tx, ctx: EventContext, e: DomainEvent): Promise<void> {
  switch (e.type) {
    case "sales.day_closed":
      if (e.amount > 0)
        await post(tx, ctx, { type: "sales", date: e.date, narration: `Prasadam sales of ${e.date}`, source: "sales_day", sourceRef: e.ref, lines: [{ key: "cash_counter", debit: e.amount }, { key: "sales", credit: e.amount }] }, AUTO);
      return;
    case "sales.day_reopened": {
      const [live] = await tx
        .select({ id: vouchers.id })
        .from(vouchers)
        .where(and(eq(vouchers.orgId, ctx.orgId), eq(vouchers.source, "sales_day"), eq(vouchers.sourceRef, e.ref), isNull(vouchers.reversedById), isNull(vouchers.reversesId)));
      if (live) await reverse(tx, ctx, live.id, "sales day reopened", AUTO);
      return;
    }
    case "procurement.goods_received": {
      const total = e.value.raw + e.value.packing + e.value.goods;
      if (total <= 0) return;
      const vendor = e.from.kind === "vendor";
      await post(
        tx,
        ctx,
        {
          type: vendor ? "purchase" : "journal",
          date: e.date,
          narration: vendor ? `Goods received ${e.ref} from ${e.from.name}` : `Donation in kind ${e.ref} from ${e.from.name}`,
          source: "grn",
          sourceRef: e.ref,
          partyName: e.from.name,
          lines: [...stockLines(e.value, "debit"), e.from.kind === "vendor" ? { key: "creditors", credit: total, supplierId: e.from.supplierId } : { key: "donations_kind", credit: total }],
        },
        AUTO,
      );
      // paid on the spot: the vendor is settled at once, out of cash in hand or the bank
      if (e.from.kind === "vendor" && e.from.paid)
        await post(
          tx,
          ctx,
          {
            type: "payment",
            date: e.date,
            narration: `Paid ${e.from.paid === "cash" ? "in cash" : "online"} for ${e.ref} to ${e.from.name}`,
            source: "grn_paid",
            sourceRef: e.ref,
            partyName: e.from.name,
            lines: [{ key: "creditors", debit: total, supplierId: e.from.supplierId }, { key: e.from.paid === "cash" ? "cash_counter" : "bank", credit: total }],
          },
          AUTO,
        );
      return;
    }
    case "inventory.opening_stock": {
      // already owned before the app: stock up, against the opening balance (not a purchase, not owed)
      const total = e.value.raw + e.value.packing + e.value.goods;
      if (total <= 0) return;
      // typed by a person for a past day, so a closed period stays closed (no AUTO)
      await post(tx, ctx, { type: "journal", date: e.date, narration: `Opening stock (${e.ref}), at cost`, source: "opening_stock", sourceRef: e.ref, lines: [...stockLines(e.value, "debit"), { key: "opening_diff", credit: total }] });
      return;
    }
    case "inventory.opening_stock_undone": {
      const [live] = await tx
        .select({ id: vouchers.id })
        .from(vouchers)
        .where(and(eq(vouchers.orgId, ctx.orgId), eq(vouchers.source, "opening_stock"), eq(vouchers.sourceRef, e.ref), isNull(vouchers.reversedById), isNull(vouchers.reversesId)));
      if (live) await reverse(tx, ctx, live.id, "opening stock entered by mistake");
      return;
    }
    case "inventory.materials_out": {
      const total = e.value.raw + e.value.packing + e.value.goods;
      if (Math.abs(total) < 0.01) return;
      const key = { production: "consumed", issue: "consumed", sale: "cogs", expiry: "wastage", count: "stock_diff" }[e.reason];
      const what = { production: "Materials used in production", issue: "Materials issued", sale: "Cost of goods sold", expiry: "Expired stock written off", count: "Stock count correction" }[e.reason];
      // stock out → expense up; a count that found more stock reverses the direction
      const out = total > 0;
      const abs = { raw: Math.abs(e.value.raw), packing: Math.abs(e.value.packing), goods: Math.abs(e.value.goods) };
      await post(
        tx,
        ctx,
        {
          type: "journal",
          date: e.date,
          narration: `${what} (${e.ref}), at purchase cost`,
          source: "stock",
          sourceRef: e.ref,
          lines: out ? [{ key, debit: total }, ...stockLines(abs, "credit")] : [{ key, credit: -total }, ...stockLines(abs, "debit")],
        },
        AUTO,
      );
      return;
    }
    case "billing.bill_posted":
      if (e.amount > 0)
        await post(tx, ctx, { type: "sales", date: e.date, narration: `Credit sale ${e.ref} to ${e.clientName}`, source: "bill", sourceRef: e.ref, partyName: e.clientName, lines: [{ key: "debtors", debit: e.amount, clientId: e.clientId }, { key: "sales", credit: e.amount }] }, AUTO);
      return;
    case "billing.bill_cancelled": {
      const [live] = await tx
        .select({ id: vouchers.id })
        .from(vouchers)
        .where(and(eq(vouchers.orgId, ctx.orgId), eq(vouchers.source, "bill"), eq(vouchers.sourceRef, e.ref), isNull(vouchers.reversedById), isNull(vouchers.reversesId)));
      if (live) await reverse(tx, ctx, live.id, "bill cancelled", AUTO);
      return;
    }
  }
}

function stockLines(v: StockValue, side: "debit" | "credit"): PostLine[] {
  // a zero line is dropped by post()
  return [
    { key: "stock_raw", [side]: v.raw },
    { key: "stock_packing", [side]: v.packing },
    { key: "stock_goods", [side]: v.goods },
  ];
}
