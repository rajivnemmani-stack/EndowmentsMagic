import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { idParam } from "@/modules/platform";
import { customerStatement, getBill, listBills } from "@/modules/billing";

type Ctx = RouteContext<"/api/bills/[id]">;

/** GET - one bill, with what the customer owed on their other bills before it (for the WhatsApp message). */
const load = guarded("billing.view", async (_req, me, ctx: Ctx) => {
  const bill = await getBill(me.orgId, idParam((await ctx.params).id));
  const st = await customerStatement(me.orgId, bill.clientId);
  const earlier = st.open.filter((o) => o.billNo !== bill.docNo && (o.old ? o.billDate <= bill.billDate : o.billDate < bill.billDate || (o.billDate === bill.billDate && o.billNo < bill.docNo))).map((o) => o.balance);
  // what is left of money they paid ahead: only true today for their latest bill (an older one, shared
  // again, would otherwise mix in money paid after it)
  const later = (await listBills(me.orgId, { clientId: bill.clientId, from: bill.billDate })).some((b) => b.status !== "cancelled" && b.id !== bill.id && (b.billDate > bill.billDate || b.id > bill.id));
  return { bill, earlier, advanceLeft: later ? 0 : st.advance };
});

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}
