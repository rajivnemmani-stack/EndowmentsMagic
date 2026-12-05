import { body, idempotencyKey, replayable } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { UnitInput, createUnit } from "@/modules/catalog";

export const POST = guarded("masters.edit", async (req, me) => {
  const input = await body(req, UnitInput);
  return replayable(me, idempotencyKey(req), "units.create", async () => ({ unit: await createUnit(me, input) }));
});
