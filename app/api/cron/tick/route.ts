import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { errorResponse } from "@/modules/platform";
import { tick } from "./run";

/** For hosted schedulers: POST with `Authorization: Bearer $CRON_SECRET`. Disabled when CRON_SECRET is not set. */
export async function POST(req: Request) {
  await connection();
  const secret = process.env.CRON_SECRET;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) return Response.json({ message: "Not allowed" }, { status: 403 });
  try {
    return Response.json(await tick());
  } catch (e) {
    return errorResponse(e);
  }
}
