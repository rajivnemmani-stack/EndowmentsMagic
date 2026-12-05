import { body, idempotencyKey, replayable } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { StorageInput, createStorage } from "@/modules/catalog";

export const POST = guarded("masters.edit", async (req, me) => {
  const input = await body(req, StorageInput);
  return replayable(me, idempotencyKey(req), "storages.create", async () => ({ storage: await createStorage(me, input) }));
});
