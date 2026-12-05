import { z } from "zod";
import { body, clientAddress, rateLimit } from "@/modules/platform";
import { currentActor, login, meDTO, open } from "@/modules/identity";

const Login = z.object({ username: z.string().trim().min(1).max(64), password: z.string().min(1).max(200) });

/** POST /api/auth/login { username, password } → sets the session cookie. */
export const POST = open(async (req) => {
  rateLimit(`login:${clientAddress(req)}`, 20, 10 * 60_000); // password spraying from one address
  const { username, password } = await body(req, Login);
  await login(username, password, req.headers.get("user-agent"));
  const me = await currentActor();
  return { me: me && (await meDTO(me)) };
});
