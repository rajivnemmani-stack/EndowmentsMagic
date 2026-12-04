import { body, guarded } from "@/lib/api";
import { ItemInput, createItem } from "@/lib/masters";

export const POST = guarded("masters.edit", async (req) => ({ item: await createItem(await body(req, ItemInput)) }));
