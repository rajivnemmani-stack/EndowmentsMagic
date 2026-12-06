import "server-only";

/** assistant: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { handleInbound } from "./handle";
