import { z } from "zod";
import { body, open } from "@/lib/api";
import { currentActor, login, meDTO } from "@/lib/auth";

const Login = z.object({ username: z.string().trim().min(1).max(64), password: z.string().min(1).max(200) });

/** POST /api/auth/login { username, password } → sets the session cookie. */
export const POST = open(async (req) => {
  const { username, password } = await body(req, Login);
  await login(username, password, req.headers.get("user-agent"));
  const me = await currentActor();
  return { me: me && (await meDTO(me)) };
});
