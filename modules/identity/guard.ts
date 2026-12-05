import "server-only";
import { requireUser, type Actor } from "./auth";
import type { Permission } from "./permissions";
import { assertSameOrigin, type Ctx, errorResponse } from "@/modules/platform";

/**
 * Route wrapper: same-origin check → permission check → handler. ApiErrors become JSON responses.
 * `permission: null` = any signed-in user.
 */
export function guarded<C extends Ctx = Ctx>(
  permission: Permission | null,
  fn: (req: Request, me: Actor, ctx: C) => Promise<unknown>,
  opts: { allowPasswordChange?: boolean } = {},
) {
  return async (req: Request, ctx: C) => {
    try {
      assertSameOrigin(req);
      const me = await requireUser(permission ?? undefined, opts);
      const result = await fn(req, me, ctx);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** For endpoints that run before sign-in (login). */
export function open(fn: (req: Request) => Promise<unknown>) {
  return async (req: Request) => {
    try {
      assertSameOrigin(req);
      const result = await fn(req);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}
