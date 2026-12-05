import { connection } from "next/server";
import { guarded } from "@/modules/identity";
import { ApiError, imageResponse, saveImage } from "@/modules/platform";
import { dayImage, dayParam, setDayImage } from "@/modules/sales";

type Ctx = RouteContext<"/api/sales/[date]/image">;

/** POST (image body) — keep the photographed daily-sales sheet with that day (audit trail). */
export const POST = guarded("sales.edit", async (req, me, ctx: Ctx) => {
  const date = dayParam((await ctx.params).date);
  await setDayImage(me, date, await saveImage(req, `sales-${me.orgId}-${date}`));
});

const load = guarded("sales.view", async (_req, me, ctx: Ctx) => {
  const file = await dayImage(me, dayParam((await ctx.params).date));
  if (!file) throw new ApiError(404, "no_image", "No image");
  return imageResponse(file);
});

export async function GET(req: Request, ctx: Ctx) {
  await connection();
  return load(req, ctx);
}
