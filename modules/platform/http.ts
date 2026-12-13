import "server-only";
import type { z } from "zod";
import { ApiError } from "./errors";
import { readBody } from "./uploads";

const MAX_JSON_BYTES = 1024 * 1024;

/** Parse a JSON body with a zod schema; 400 with the first message on failure, 413 over `max` bytes. */
export async function body<T extends z.ZodType>(req: Request, schema: T, max = MAX_JSON_BYTES): Promise<z.infer<T>> {
  const raw = (await readBody(req, max)).toString("utf8");
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    /* not JSON → schema error below */
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    // our own messages are sentences for people ("Give the owner's email..."): shown as they are.
    // zod's built-in ones ("Invalid input: expected string") only make sense with the field named.
    const builtIn = /^(Invalid|Too (small|big)|Unrecognized|Expected|Required)\b/.test(issue.message);
    throw new ApiError(400, "invalid", builtIn ? `${issue.path.join(".") || "body"}: ${issue.message}` : issue.message);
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

export type Ctx = { params: Promise<Record<string, string>> };

export const NO_PARAMS: Ctx = { params: Promise.resolve({}) };

/**
 * Where links in emails point: APP_URL (required in production, so a forged Host header can never
 * steer a reset link elsewhere), or in development the address this request came to.
 */
export function appOrigin(req: Request): string {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") throw new ApiError(500, "no_app_url", "Set APP_URL (the address people open the app at) so emailed links point to it");
  return new URL(req.url).origin;
}
