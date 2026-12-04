import { body, guarded } from "@/lib/api";
import { ReceiveInput, receive } from "@/lib/inventory";

export const POST = guarded("inventory.move", async (req, me) => receive(me, await body(req, ReceiveInput)));
