import { body, handle } from "@/lib/api";
import { ItemInput, createItem } from "@/lib/masters";

export const POST = handle(async (req: Request) => ({ item: await createItem(await body(req, ItemInput)) }));
