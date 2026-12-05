import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { SalesSaveInput, dayParam, saveDay } from "@/modules/sales";

/** PUT — full replace of an open day's lines (safe to repeat: autosave / outbox retries). */
export const PUT = guarded("sales.edit", async (req, me, ctx: RouteContext<"/api/sales/[date]">) => ({
  day: await saveDay(me, dayParam((await ctx.params).date), await body(req, SalesSaveInput)),
}));
