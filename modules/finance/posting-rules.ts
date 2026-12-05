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
      const total = e.value.raw + e.value.packing;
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
      return;
    }
    case "inventory.materials_out": {
      const total = e.value.raw + e.value.packing;
      if (Math.abs(total) < 0.01) return;
      const key = { production: "consumed", issue: "consumed", expiry: "wastage", count: "stock_diff" }[e.reason];
      const what = { production: "Materials used in production", issue: "Materials issued", expiry: "Expired stock written off", count: "Stock count correction" }[e.reason];
      // stock out → expense up; a count that found more stock reverses the direction
      const out = total > 0;
      const abs = { raw: Math.abs(e.value.raw), packing: Math.abs(e.value.packing) };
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
  }
}

function stockLines(v: StockValue, side: "debit" | "credit"): PostLine[] {
  return [
    { key: "stock_raw", [side]: v.raw },
    { key: "stock_packing", [side]: v.packing },
  ];
}
