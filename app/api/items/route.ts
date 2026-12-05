import { body, idempotencyKey, replayable } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ItemInput, createItem } from "@/modules/catalog";

export const POST = guarded("masters.edit", async (req, me) => {
  const input = await body(req, ItemInput);
  return replayable(me, idempotencyKey(req), "items.create", async () => ({ item: await createItem(me, input) }));
});
