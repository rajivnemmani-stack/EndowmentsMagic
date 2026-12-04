import { connection } from "next/server";
import { NO_PARAMS, body, guarded } from "@/lib/api";
import { UserCreate, createUser, listRoles, listUsers } from "@/lib/users";

const load = guarded("users.manage", async (_req, me) => ({ users: await listUsers(me), roles: await listRoles(me) }));

/** GET /api/users → users + roles (one call for the User management screen). */
export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

export const POST = guarded("users.manage", async (req, me) => ({ user: await createUser(me, await body(req, UserCreate)) }));
