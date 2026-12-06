import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { StorageInput } from "@/modules/catalog";
import { CONTROLLED, controlled } from "../_approvals";

export const POST = guarded("masters.edit", async (req, me) => controlled(req, me, CONTROLLED.storageCreate, await body(req, StorageInput)));
