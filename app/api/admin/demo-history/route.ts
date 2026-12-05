import { z } from "zod";
import { ApiError, body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { loadDemoHistory } from "@/modules/onboarding";

/** POST {orgId?, days?} — fill an entity with ~6 months of demo history (not in production). */
export const POST = guarded("entities.manage", async (req, me) => {
  if (process.env.NODE_ENV === "production") throw new ApiError(404, "not_found", "Not available");
  const { orgId, days } = await body(req, z.object({ orgId: z.number().int().positive().optional(), days: z.number().int().min(1).max(400).default(180) }));
  const target = orgId ?? me.orgId;
  if (!me.entities.some((e) => e.id === target)) throw new ApiError(403, "forbidden", "No access to that entity");
  return loadDemoHistory(me, target, days);
});
