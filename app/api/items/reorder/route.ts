import { z } from "zod";
import { body, handle } from "@/lib/api";
import { reorderItems } from "@/lib/masters";

export const POST = handle(async (req: Request) => {
  await reorderItems((await body(req, z.object({ ids: z.array(z.number().int().positive()).max(5000) }))).ids);
});
