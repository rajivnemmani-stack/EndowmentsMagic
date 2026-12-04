import { body, guarded } from "@/lib/api";
import { ProduceInput, previewProduction } from "@/lib/inventory";

/** Material check before recording production (no changes made). */
export const POST = guarded("inventory.view", async (req, me) => ({ plan: await previewProduction(me, await body(req, ProduceInput)) }));
