import type { NextRequest } from "next/server";
import { errorResponse, submitSheet } from "@/lib/repo";

/** POST /api/sheets/:id/submit — locks the sheet. Refused while any row still needs review. */
export async function POST(_req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/submit">) {
  try {
    return Response.json({ sheet: await submitSheet(Number((await ctx.params).id)) });
  } catch (e) {
    return errorResponse(e);
  }
}
