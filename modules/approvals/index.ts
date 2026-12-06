import "server-only";

/** approvals: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { approvalSummary, decide, defineAction, getRequest, listRequests, markSeen, registry, submit, withdraw } from "./workflow";
export type { Action } from "./workflow";
export type { Snapshot } from "./types";
