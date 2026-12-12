import "server-only";

/** identity: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { actorFor, actorIn, authRequired, changeOwnPassword, currentActor, login, logout, meDTO, requireUser, setEntity, switchUser, userIdByUsername, usersByPhone, usersWithPhone } from "./auth";
export type { Actor } from "./auth";
export { businessKind, wordsFor } from "./business";
export type { BusinessKind, WordKey } from "./business";
export { listEntities } from "./entities";
export { guarded, open } from "./guard";
export { createFirstAdmin, ensureSystemRoles, grantRole, seedTestUsers, seedUser } from "./seed";
export { createRole, createUser, deleteRole, GrantAccess, grantAccess, listRoles, listUsers, PasswordReset, resetPassword, RoleInput, updateRole, updateUser, UserCreate, UserUpdate } from "./users";
export { ALL_MODULE_KEYS, ALWAYS_ON, MODULE_INFO, MODULE_KEYS, moduleAccess, PLANS, permissionsFor, planModules } from "./plans";
export type { ModuleInfo, PlanDef } from "./plans";
export { createAccount, leaveBusiness, openBusiness, operatorOnly, OwnerInput, peopleByEntity } from "./operator";
export { AUTH_MAIL_REF, checkLink, sendInvite, sendPasswordReset, redeemLink } from "./tokens";
export type { TokenPurpose } from "./tokens";
