import { body, guarded } from "@/lib/api";
import { CategoryInput, createCategory } from "@/lib/masters";

export const POST = guarded("masters.edit", async (req) => ({ category: await createCategory(await body(req, CategoryInput)) }));
