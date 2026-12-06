import { z } from "zod";
import { body, day, getDb, idParam } from "@/modules/platform";
import { todayIST } from "@/modules/platform/client";
import { guarded } from "@/modules/identity";
import { setPromise } from "@/modules/payments";

const Input = z.object({
  /** null = clear the promise */
  promisedOn: day.nullable(),
  /** only these bills; none = all their open bills */
  dueIds: z.array(z.number().int().positive()).max(200).nullish(),
});

/** PUT — the day the customer promised to pay (they are asked for the money that day, then every few days), or clear it. Kept in the promise history. */
export const PUT = guarded("payments.edit", async (req, me, ctx: RouteContext<"/api/bills/customers/[id]/promise">) => {
  const clientId = idParam((await ctx.params).id);
  const input = await body(req, Input);
  return setPromise(await getDb(), me.orgId, clientId, input.promisedOn, { source: "app", by: me.username, today: todayIST(), dueIds: input.dueIds ?? undefined });
});
