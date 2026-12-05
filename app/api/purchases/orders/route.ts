import { connection } from "next/server";
import { atomicOnce, body, idempotencyKey, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { PoInput, createPo, listPos } from "@/modules/procurement";

const load = guarded("purchases.view", async (req, me) => ({ orders: await listPos(me, { open: new URL(req.url).searchParams.get("open") === "1" }) }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

export const POST = guarded("purchases.edit", async (req, me) => {
  const input = await body(req, PoInput);
  return atomicOnce(me, idempotencyKey(req), "purchases.order", (tx) => createPo(tx, me, input));
});
