import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { ProductInput } from "@/modules/catalog";
import { CONTROLLED, controlled } from "../_approvals";

/** POST - a product with all its sizes, saved together (or sent for approval together). */
export const POST = guarded("masters.edit", async (req, me) => controlled(req, me, CONTROLLED.productSave, await body(req, ProductInput)));
