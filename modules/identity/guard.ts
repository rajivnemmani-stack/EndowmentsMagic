import "server-only";
import { requireUser, type Actor } from "./auth";
import type { Permission } from "./permissions";
import { ApiError, assertSameOrigin, type Ctx, errorResponse } from "@/modules/platform";

type GuardOpts = {
  allowPasswordChange?: boolean;
  /** still allowed while the business is suspended (switching away, own password) */
  allowSuspended?: boolean;
};

/** A suspended business can still be looked at by whoever may see it, but nothing can be changed. */
function assertWritable(req: Request, me: Actor, opts: GuardOpts) {
  if (req.method === "GET" || req.method === "HEAD" || opts.allowSuspended || !me.tenant.suspended) return;
  throw new ApiError(403, "suspended", "This business is suspended: nothing can be changed until it is reactivated");
}

/**
 * Route wrapper: same-origin check → permission check → handler. ApiErrors become JSON responses.
 * `permission: null` = any signed-in user. Writes to a suspended business are refused.
 */
export function guarded<C extends Ctx = Ctx>(
  permission: Permission | null,
  fn: (req: Request, me: Actor, ctx: C) => Promise<unknown>,
  opts: GuardOpts = {},
) {
  return async (req: Request, ctx: C) => {
    try {
      assertSameOrigin(req);
      const me = await requireUser(permission ?? undefined, opts);
      assertWritable(req, me, opts);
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
