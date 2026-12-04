import { body, guarded } from "@/lib/api";
import { IssueInput, issue } from "@/lib/inventory";

export const POST = guarded("inventory.move", async (req, me) => issue(me, await body(req, IssueInput)));
