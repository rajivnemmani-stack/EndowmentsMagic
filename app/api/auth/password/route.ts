import { z } from "zod";
import { body } from "@/modules/platform";
import { changeOwnPassword, guarded } from "@/modules/identity";

/** POST /api/auth/password { current, next } — change your own password. */
export const POST = guarded(
  null,
  async (req, me) => {
    const { current, next } = await body(req, z.object({ current: z.string().max(200), next: z.string().max(200) }));
    await changeOwnPassword(me, current, next);
  },
  { allowPasswordChange: true, allowSuspended: true },
);
