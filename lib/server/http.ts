import "server-only";
import { NextResponse } from "next/server";
import { optionalEnv } from "./env";

/** An error that is safe to turn into an HTTP response. */
export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (msg = "Invalid request.") => new HttpError(400, "BAD_REQUEST", msg);
export const unauthorized = () => new HttpError(401, "UNAUTHORIZED", "Please sign in.");
export const notFound = (msg = "Not found.") => new HttpError(404, "NOT_FOUND", msg);
export const conflict = (msg = "Conflict.") => new HttpError(409, "CONFLICT", msg);

/**
 * CSRF / cross-site guard: a browser always sends `Origin` on cross-site POST/PUT/DELETE.
 * If it is present it must be our own site. Requests without Origin (Razorpay webhook, server-to-server) pass;
 * they are protected by their own signature / Bearer token.
 */
function assertSameOrigin(req: Request): void {
  const m = req.method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return;
  // Modern browsers label every request; a cross-site mutating call is never legitimate for this API.
  if (req.headers.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "FORBIDDEN", "Cross-site request blocked.");
  const origin = req.headers.get("origin");
  if (!origin) return;
  const allowed = new Set<string>();
  for (const h of [req.headers.get("x-forwarded-host"), req.headers.get("host")]) if (h) allowed.add(h.split(",")[0].trim().toLowerCase());
  const appUrl = optionalEnv("APP_URL");
  if (appUrl) { try { allowed.add(new URL(appUrl).host.toLowerCase()); } catch { /* ignore bad APP_URL */ } }
  let host = "";
  try { host = new URL(origin).host.toLowerCase(); } catch { /* "null" or malformed */ }
  if (!host || !allowed.has(host)) throw new HttpError(403, "FORBIDDEN", "Cross-site request blocked.");
}

/**
 * Wraps a route handler: any thrown HttpError becomes `{ error: { code, message } }`
 * (see API_CONTRACT.md). Unknown errors are logged and returned as a generic 500
 * so database / provider details never leak to the browser.
 */
export function route<Args extends unknown[]>(
  handler: (req: Request, ...args: Args) => Promise<Response>,
) {
  return async (req: Request, ...args: Args): Promise<Response> => {
    try {
      assertSameOrigin(req);
      return await handler(req, ...args);
    } catch (e) {
      if (e instanceof HttpError) {
        return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status });
      }
      console.error("[api] unhandled error:", e);
      return NextResponse.json(
        { error: { code: "SERVER_ERROR", message: "Something went wrong." } },
        { status: 500 },
      );
    }
  };
}

/** Never cache personal data. */
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
