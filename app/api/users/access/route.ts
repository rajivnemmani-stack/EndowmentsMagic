import { body } from "@/modules/platform";
import { GrantAccess, grantAccess, guarded } from "@/modules/identity";

/** POST {username, roleId} — add an existing person to the active entity. */
export const POST = guarded("users.manage", async (req, me) => ({ user: await grantAccess(me, await body(req, GrantAccess)) }));
