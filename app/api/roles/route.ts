import { body, guarded } from "@/lib/api";
import { RoleInput, createRole, listRoles } from "@/lib/users";

export const POST = guarded("users.manage", async (req, me) => {
  await createRole(me, await body(req, RoleInput));
  return { roles: await listRoles(me) };
});
