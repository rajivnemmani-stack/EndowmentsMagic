import "server-only";

/** identity: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { actorIn, authRequired, changeOwnPassword, currentActor, login, logout, meDTO, requireUser, setEntity, switchUser } from "./auth";
export type { Actor } from "./auth";
export { listEntities } from "./entities";
export { guarded, open } from "./guard";
export { createFirstAdmin, ensureSystemRoles, grantRole, seedTestUsers } from "./seed";
export { createRole, createUser, deleteRole, GrantAccess, grantAccess, listRoles, listUsers, PasswordReset, resetPassword, RoleInput, updateRole, updateUser, UserCreate, UserUpdate } from "./users";
