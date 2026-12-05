import { body, idempotencyKey, replayable } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { CategoryInput, createCategory } from "@/modules/catalog";

export const POST = guarded("masters.edit", async (req, me) => {
  const input = await body(req, CategoryInput);
  return replayable(me, idempotencyKey(req), "categories.create", async () => ({ category: await createCategory(me, input) }));
});
