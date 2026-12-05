import { connection } from "next/server";
import { body, idempotencyKey, NO_PARAMS, replayable } from "@/modules/platform";
import { createUser, guarded, listRoles, listUsers, UserCreate } from "@/modules/identity";

const load = guarded("users.manage", async (_req, me) => ({ users: await listUsers(me), roles: await listRoles(me) }));

/** GET /api/users → users + roles (one call for the User management screen). */
export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

export const POST = guarded("users.manage", async (req, me) => {
  const input = await body(req, UserCreate);
  return replayable(me, idempotencyKey(req), "users.create", async () => ({ user: await createUser(me, input) }));
});
