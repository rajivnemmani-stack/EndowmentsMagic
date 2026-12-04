import { body, guarded } from "@/lib/api";
import { AdjustInput, adjust } from "@/lib/inventory";

export const POST = guarded("inventory.adjust", async (req, me) => adjust(me, await body(req, AdjustInput)));
