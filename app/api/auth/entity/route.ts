import { z } from "zod";
import { body } from "@/modules/platform";
import { guarded, setEntity } from "@/modules/identity";

/** POST {orgId} — switch the entity you are working in. */
export const POST = guarded(null, async (req, me) => {
  const { orgId } = await body(req, z.object({ orgId: z.number().int().positive() }));
  await setEntity(me, orgId);
}, { allowSuspended: true });
