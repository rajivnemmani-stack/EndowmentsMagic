import { z } from "zod";
import { body, clientAddress, rateLimit } from "@/modules/platform";
import { open, redeemLink } from "@/modules/identity";

const SetPassword = z.object({ token: z.string().max(100), purpose: z.enum(["reset", "invite"]), password: z.string().max(200) });

/** POST { token, purpose, password } — choose a password through a one-time link; signs this browser in. */
export const POST = open(async (req) => {
  rateLimit(`link:${clientAddress(req)}`, 60, 10 * 60_000);
  const { token, purpose, password } = await body(req, SetPassword);
  await redeemLink(token, purpose, password, req.headers.get("user-agent"));
});
