import { connection } from "next/server";
import { ApiError, atomicOnce, idempotencyKey, NO_PARAMS } from "@/modules/platform";
import { guarded } from "@/modules/identity";
import { DirectReceiptInput, ReceiveGoodsInput, listGrns, receiveDirect, receiveGoods } from "@/modules/procurement";

const load = guarded("purchases.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  return { receipts: await listGrns(me, { from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined }) };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — material receipt: {poId, …} against an order, or {source: vendor|donor, …} direct. Idempotent. */
export const POST = guarded("purchases.receive", async (req, me) => {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "bad_json", "Invalid request");
  }
  const key = idempotencyKey(req);
  if (raw && typeof raw === "object" && "poId" in raw) {
    const input = parse(ReceiveGoodsInput, raw);
    return atomicOnce(me, key, "purchases.receive", (tx) => receiveGoods(tx, me, input));
  }
  const input = parse(DirectReceiptInput, raw);
  return atomicOnce(me, key, "purchases.receive", (tx) => receiveDirect(tx, me, input));
});

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string }[] } } }, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(422, "invalid", r.error.issues[0]?.message ?? "Invalid input");
  return r.data;
}
