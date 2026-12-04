import { connection } from "next/server";
import { NO_PARAMS, guarded } from "@/lib/api";
import { isDay } from "@/lib/dates";
import { listMoves } from "@/lib/inventory";
import type { ItemType } from "@/lib/types";

/** GET /api/inventory/moves?type=&itemId=&from=&to= → stock ledger, newest first. */
const load = guarded("inventory.view", async (req, me) => {
  const sp = new URL(req.url).searchParams;
  const from = sp.get("from") ?? "";
  const to = sp.get("to") ?? "";
  return {
    moves: await listMoves(me, {
      itemId: Number(sp.get("itemId")) || undefined,
      type: (sp.get("type") as ItemType) || undefined,
      from: isDay(from) ? from : undefined,
      to: isDay(to) ? to : undefined,
    }),
  };
});

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}
