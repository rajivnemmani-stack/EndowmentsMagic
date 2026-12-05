import "server-only";

/** capture: public server API. Other modules and app routes import only this, client.ts and schema.ts. */
export { AiNotConfigured, aiReadSheet } from "./ocr/ai-fallback";
