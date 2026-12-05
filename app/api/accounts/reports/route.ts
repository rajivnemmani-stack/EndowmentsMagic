import { connection } from "next/server";
import { ApiError, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { isDay, todayIST } from "@/modules/platform/client";
import { balanceSheet, bookEntities, incomeExpenditure, ledger, receiptsPayments, trialBalance, vendorsReport } from "@/modules/finance";

/**
 * GET ?kind=tb|ie|rp|bs|ledger|vendors &from&to &scope=active|all|<entityId> [&accountId]
 * Statements for one entity or all of them side by side (EO).
 */
const load = guarded("accounts.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const to = isDay(sp.get("to") ?? "") ? sp.get("to")! : todayIST();
  const from = isDay(sp.get("from") ?? "") ? sp.get("from")! : `${to.slice(0, 4)}-04-01`;
  const sc = sp.get("scope") ?? "active";
  const ents = await bookEntities(me, sc === "all" ? "all" : sc === "active" ? "active" : Number(sc));
  switch (sp.get("kind")) {
    case "tb": return trialBalance(ents, to);
    case "ie": return incomeExpenditure(ents, from, to);
    case "rp": return receiptsPayments(ents, from, to);
    case "bs": return balanceSheet(ents, to);
    case "vendors": return vendorsReport(ents, to);
    case "ledger": {
      if (ents.length !== 1) throw new ApiError(422, "one_entity", "A ledger is for one entity");
      return ledger(ents[0].id, Number(sp.get("accountId")), from, to);
    }
    default: throw new ApiError(400, "bad_kind", "Unknown report");
  }
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
