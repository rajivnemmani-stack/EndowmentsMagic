import { body, guarded } from "@/lib/api";
import { UnitInput, createUnit } from "@/lib/masters";

export const POST = guarded("masters.edit", async (req) => ({ unit: await createUnit(await body(req, UnitInput)) }));
