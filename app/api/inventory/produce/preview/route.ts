import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ProduceInput, previewProduction } from "@/modules/inventory";

/** Material check before recording production (no changes made). */
export const POST = guarded("inventory.view", async (req, me) => ({ plan: await previewProduction(me, await body(req, ProduceInput)) }));
