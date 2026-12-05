import { connection } from "next/server";
import { body, idempotencyKey, NO_PARAMS, replayable } from "@/modules/platform";
import { guarded, listEntities } from "@/modules/identity";
import { EntityInput, createEntity } from "@/modules/onboarding";

/** GET — entities the user can work in. */
const load = guarded(null, async (_req, me) => ({ entities: await listEntities(me) }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — create an entity (temple / unit); the creator becomes its administrator. */
export const POST = guarded("entities.manage", async (req, me) => {
  const input = await body(req, EntityInput);
  return replayable(me, idempotencyKey(req), "entities.create", () => createEntity(me, input));
});
