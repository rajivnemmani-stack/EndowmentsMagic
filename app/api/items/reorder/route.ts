import { z } from "zod";
import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CONTROLLED, controlled } from "../../_approvals";

export const POST = guarded("masters.edit", async (req, me) =>
  controlled(req, me, CONTROLLED.itemReorder, await body(req, z.object({ ids: z.array(z.number().int().positive()).max(5000) }))),
);
