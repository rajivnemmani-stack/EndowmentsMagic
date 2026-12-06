import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { UnitInput } from "@/modules/catalog";
import { CONTROLLED, controlled } from "../_approvals";

export const POST = guarded("masters.edit", async (req, me) => controlled(req, me, CONTROLLED.unitCreate, await body(req, UnitInput)));
