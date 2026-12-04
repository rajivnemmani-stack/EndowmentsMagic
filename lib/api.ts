import "server-only";
import type { z } from "zod";
import { requireUser, type Actor } from "./auth";
import type { Permission } from "./permissions";
import { ApiError, errorResponse } from "./repo";

/** Parse a JSON body with a zod schema; 400 with the first message on failure. */
export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError(400, "invalid", `${issue.path.join(".") || "body"}: ${issue.message}`);
  }
  return parsed.data;
}

export function idParam(raw: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, "bad_id", "Bad id");
  return id;
}

/** Writes must come from our own pages (CSRF defence on top of the SameSite cookie). */
export function assertSameOrigin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (!origin) return; // non-browser clients (tests, scripts) don't send it
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (new URL(origin).host !== host) throw new ApiError(403, "bad_origin", "Cross-site request refused");
}

type Ctx = { params: Promise<Record<string, string>> };
export const NO_PARAMS: Ctx = { params: Promise.resolve({}) };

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
