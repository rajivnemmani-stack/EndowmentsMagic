import { after } from "next/server";
import { z } from "zod";
import { appOrigin, body, clientAddress, rateLimit } from "@/modules/platform";
import { open, sendPasswordReset } from "@/modules/identity";
import { emailLive } from "@/modules/messaging";

const Forgot = z.object({ email: z.string().trim().toLowerCase().min(3).max(254) });

/**
 * POST { email } — email a reset link if an account has this address. The answer is the same
 * either way and the work happens after it is sent, so nobody can find out who has an account.
 * `email` says whether this app can send email at all (true of every address alike), so the
 * screen doesn't promise a link that can never come.
 */
export const POST = open(async (req) => {
  rateLimit(`forgot:${clientAddress(req)}`, 30, 15 * 60_000);
  const { email } = await body(req, Forgot);
  rateLimit(`forgot:${email}`, 3, 60 * 60_000); // one inbox isn't flooded
  const origin = appOrigin(req);
  after(() => sendPasswordReset(email, origin).catch((e) => console.error("[auth] reset email not queued", e)));
  return { ok: true, email: emailLive() };
});
