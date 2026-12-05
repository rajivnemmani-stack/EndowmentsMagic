import { connection } from "next/server";
import { authRequired, currentActor, meDTO } from "@/modules/identity";
import { errorResponse } from "@/modules/platform";

/** GET /api/auth/me → the signed-in user (or the POC admin), 401 if sign-in is required. */
export async function GET() {
  await connection();
  try {
    const me = await currentActor();
    if (!me) return Response.json({ error: "unauthenticated", authRequired: authRequired() }, { status: 401 });
    return Response.json({ me: await meDTO(me) });
  } catch (e) {
    return errorResponse(e);
  }
}
