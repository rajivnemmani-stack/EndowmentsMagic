import "server-only";

/** onboarding: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { bootstrap } from "./bootstrap";
export { loadDemoHistory } from "./demo-history";
export { createEntity, EntityInput } from "./entities";
