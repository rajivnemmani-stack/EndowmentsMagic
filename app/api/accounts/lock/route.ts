import { z } from "zod";
import { body } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { setLock } from "@/modules/finance";

/** POST {upTo: YYYY-MM-DD | null} — lock the books up to a date (null = unlock). */
export const POST = guarded("accounts.close", async (req, me) => {
  const { upTo } = await body(req, z.object({ upTo: z.string().nullable() }));
  await setLock(me, upTo);
});
