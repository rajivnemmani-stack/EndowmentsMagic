import { connection } from "next/server";
import { handle } from "@/lib/api";
import { itemsForAdmin } from "@/lib/masters";

const load = handle(itemsForAdmin);

/** GET /api/masters — everything the Items/Settings screens need in one call. */
export async function GET() {
  await connection(); // outside the try/catch: Next uses it to stop prerendering
  return load();
}
