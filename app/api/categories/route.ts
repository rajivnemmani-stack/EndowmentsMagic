import { body, handle } from "@/lib/api";
import { CategoryInput, createCategory } from "@/lib/masters";

export const POST = handle(async (req: Request) => ({ category: await createCategory(await body(req, CategoryInput)) }));
