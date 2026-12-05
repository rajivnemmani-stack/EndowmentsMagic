import { body, idempotencyKey, replayable } from "@/modules/platform";
import { createRole, guarded, listRoles, RoleInput } from "@/modules/identity";

export const POST = guarded("users.manage", async (req, me) => {
  const input = await body(req, RoleInput);
  await replayable(me, idempotencyKey(req), "roles.create", async () => {
    await createRole(me, input);
    return { ok: true };
  });
  return { roles: await listRoles(me) };
});
