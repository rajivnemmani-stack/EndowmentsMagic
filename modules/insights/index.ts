import "server-only";

/** insights: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { dashboard, GRAINS } from "./dashboard";
export type { Grain } from "./dashboard";
export { reportCatalogue, runReport } from "./reports";
