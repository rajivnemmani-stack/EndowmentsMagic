import { connection } from "next/server";
import { NO_PARAMS } from "@/modules/platform";
import { todayIST } from "@/modules/platform/client";
import { guarded } from "@/modules/identity";
import { customerRows } from "@/modules/billing";
import { listItems } from "@/modules/catalog";
import { sizeLabel } from "@/modules/catalog/client";
import { listAccounts } from "@/modules/finance";
import { stockOverview } from "@/modules/inventory";
import { listClientGroups } from "@/modules/parties";
import { pricesOn } from "@/modules/pricing";

/** GET — what the bill and customer screens need: customers with balances, groups, products with stock and list price, cash accounts. */
const load = guarded("billing.view", async (_req, me) => {
  const today = todayIST();
  const [customers, groups, products, stock, standard, accounts] = await Promise.all([
    customerRows(me.orgId, today),
    listClientGroups(me.orgId),
    listItems(me.orgId),
    stockOverview(me, "finished_good"),
    pricesOn(me.orgId, today),
    listAccounts(me.orgId),
  ]);
  const onHand = new Map(stock.map((s) => [s.itemId, s.onHand]));
  return {
    customers,
    groups,
    products: products.map((p) => ({ id: p.id, name: p.name, nameLocal: p.nameLocal, baseName: p.baseName, size: sizeLabel(p.size, p.sizeUnit) || null, sizeRank: (p.size ?? 0) * (p.sizeUnit === "l" || p.sizeUnit === "kg" ? 1000 : 1), unit: p.unit, allowDecimal: p.allowDecimal, onHand: onHand.get(p.id) ?? 0, listPrice: standard[p.id] ?? null })),
    cashAccounts: accounts.filter((a) => a.isCash && a.active).map((a) => ({ id: a.id, name: a.name })),
  };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
