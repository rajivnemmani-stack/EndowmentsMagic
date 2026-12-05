import { z } from "zod";
import { body } from "@/modules/platform";
import { open, switchUser } from "@/modules/identity";

/** POC only (AUTH_REQUIRED=false): become another user to test their role. */
export const POST = open(async (req) => {
  const { username } = await body(req, z.object({ username: z.string().min(1).max(64) }));
  await switchUser(username, req.headers.get("user-agent"));
});
