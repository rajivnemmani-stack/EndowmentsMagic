import { connection } from "next/server";
import { operatorOnly } from "@/modules/identity";
import { BusinessInput, createBusiness, listBusinesses } from "@/modules/onboarding";
import { appOrigin, body, NO_PARAMS } from "@/modules/platform";

/** GET — every business on the platform (platform operators only). */
const load = operatorOnly(async () => ({ businesses: await listBusinesses() }));

export async function GET(req: Request) {
  await connection();
  return load(req, NO_PARAMS);
}

/** POST — a new business with its first entity and owner (temporary password or emailed invitation). */
export const POST = operatorOnly(async (req, me) => {
  const input = await body(req, BusinessInput);
  return createBusiness(me, input, appOrigin(req));
});
