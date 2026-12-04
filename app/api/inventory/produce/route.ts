import { body, guarded } from "@/lib/api";
import { ProduceInput, produce } from "@/lib/inventory";

export const POST = guarded("inventory.move", async (req, me) => produce(me, await body(req, ProduceInput)));
