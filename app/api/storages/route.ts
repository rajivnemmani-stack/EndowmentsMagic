import { body, guarded } from "@/lib/api";
import { StorageInput, createStorage } from "@/lib/masters";

export const POST = guarded("masters.edit", async (req) => ({ storage: await createStorage(await body(req, StorageInput)) }));
