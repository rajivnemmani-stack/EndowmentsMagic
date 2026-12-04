import "server-only";
import type { z } from "zod";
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

/** Wraps a handler so ApiErrors become JSON responses. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      const result = await fn(...args);
      return result instanceof Response ? result : Response.json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}
