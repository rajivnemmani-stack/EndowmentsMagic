import "server-only";

/** platform: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { getDb, queryRows } from "./db";
export type { Executor, Tx } from "./db";
export { nextDocNo } from "./doc-numbers";
export { ApiError, errorResponse } from "./errors";
export { appOrigin, assertSameOrigin, body, idParam, NO_PARAMS } from "./http";
export type { Ctx } from "./http";
export { atomicOnce, idempotencyKey, replayable } from "./idempotency";
export { allOrganizations, createOrganization, createTenant, getOrg, getTenant, listTenants, OrgInput, tenantOfOrg, updateOrg, updateOrgSettings, updateTenant } from "./tenancy";
export type { Who } from "./tenancy";
export { amount, assertNotFuture, day, email, optionalText, pan, phone, rate, requiredText, stockQty } from "./validation";
export { clientAddress, rateLimit } from "./rate-limit";
export { imageResponse, saveImage } from "./uploads";
