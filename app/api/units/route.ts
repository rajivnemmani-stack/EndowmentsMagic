import { body, handle } from "@/lib/api";
import { UnitInput, createUnit } from "@/lib/masters";

export const POST = handle(async (req: Request) => ({ unit: await createUnit(await body(req, UnitInput)) }));
