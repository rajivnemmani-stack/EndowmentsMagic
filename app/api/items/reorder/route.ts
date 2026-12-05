import { z } from "zod";
import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { reorderItems } from "@/modules/catalog";

export const POST = guarded("masters.edit", async (req, me) => {
  await reorderItems(me, (await body(req, z.object({ ids: z.array(z.number().int().positive()).max(5000) }))).ids);
});
