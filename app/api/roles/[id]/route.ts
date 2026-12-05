import { body, idParam } from "@/modules/platform";
import { deleteRole, guarded, listRoles, RoleInput, updateRole } from "@/modules/identity";

type Ctx = RouteContext<"/api/roles/[id]">;

export const PUT = guarded("users.manage", async (req, me, ctx: Ctx) => {
  await updateRole(me, idParam((await ctx.params).id), await body(req, RoleInput));
  return { roles: await listRoles(me) };
});

export const DELETE = guarded("users.manage", async (_req, me, ctx: Ctx) => {
  await deleteRole(me, idParam((await ctx.params).id));
  return { roles: await listRoles(me) };
});
