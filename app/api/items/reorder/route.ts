import { z } from "zod";
import { body, guarded } from "@/lib/api";
import { reorderItems } from "@/lib/masters";

export const POST = guarded("masters.edit", async (req) => {
  await reorderItems((await body(req, z.object({ ids: z.array(z.number().int().positive()).max(5000) }))).ids);
});
