import { z } from "zod";
import { body, clientAddress, rateLimit } from "@/modules/platform";
import { checkLink, open } from "@/modules/identity";

const Check = z.object({ token: z.string().max(100), purpose: z.enum(["reset", "invite"]) });

/** POST { token, purpose } — is this reset / invitation link still good? Who is it for? */
export const POST = open(async (req) => {
  rateLimit(`link:${clientAddress(req)}`, 60, 10 * 60_000);
  const { token, purpose } = await body(req, Check);
  return { account: await checkLink(token, purpose) };
});
