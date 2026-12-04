import { body, guarded } from "@/lib/api";
import { WriteOffInput, writeOffExpired } from "@/lib/inventory";

export const POST = guarded("inventory.adjust", async (req, me) => writeOffExpired(me, await body(req, WriteOffInput)));
