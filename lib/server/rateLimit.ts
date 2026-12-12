import "server-only";
import { HttpError } from "./http";
import { optionalEnv } from "./env";

/**
 * Rate limiting on Upstash Redis (REST API, no extra npm package needed).
 * Fixed window: the first request starts a window of `windowSec` seconds; more than `limit`
 * requests inside it get HTTP 429. Counters live in Redis, so the limit works across all
 * serverless instances on Vercel (an in-memory counter would not).
 *
 * Needs UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN. If they are missing, or Upstash is
 * unreachable, a weaker per-instance in-memory limiter is used (never fully OFF, and an outage cannot block payments).
 */
let warned = false;

/** Best-effort per-instance fallback (used when Upstash is not configured or unreachable). */
const mem = new Map<string, { n: number; reset: number }>();
function memoryLimit(key: string, limit: number, windowSec: number): void {
  const now = Date.now();
  if (mem.size > 5000) for (const [k, v] of mem) if (v.reset < now) mem.delete(k);
  const e = mem.get(key);
  if (!e || e.reset < now) { mem.set(key, { n: 1, reset: now + windowSec * 1000 }); return; }
  if (++e.n > limit) throw new HttpError(429, "RATE_LIMITED", "Too many requests. Please wait a minute and try again.");
}

export async function rateLimit(name: string, id: string, limit: number, windowSec: number): Promise<void> {
  const url = optionalEnv("UPSTASH_REDIS_REST_URL");
  const token = optionalEnv("UPSTASH_REDIS_REST_TOKEN");
  if (!url || !token) {
    if (!warned) { warned = true; console.warn("[ratelimit] UPSTASH_REDIS_REST_URL / _TOKEN not set - using weaker per-instance in-memory limits."); }
    memoryLimit(`${name}:${id}`.slice(0, 120), limit, windowSec);
    return;
  }

  const key = `rl:${name}:${id.replace(/[^\w.:-]/g, "_").slice(0, 80)}`;
  let count: number;
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/multi-exec`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify([["INCR", key], ["EXPIRE", key, String(windowSec), "NX"]]),
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    count = Number(out?.[0]?.result);
    if (!Number.isFinite(count)) throw new Error(out?.[0]?.error || "bad Upstash reply");
  } catch (e) {
    console.error("[ratelimit] Upstash check failed, using in-memory limit:", e instanceof Error ? e.message : e);
    memoryLimit(`${name}:${id}`.slice(0, 120), limit, windowSec);
    return;
  }

  if (count > limit) {
    throw new HttpError(429, "RATE_LIMITED", "Too many requests. Please wait a minute and try again.");
  }
}

/**
 * Caller's IP, used only for routes with no logged-in user.
 * Vercel overwrites x-vercel-forwarded-for / x-real-ip, so a client cannot fake them. A raw x-forwarded-for can be
 * spoofed on other hosts, so it is the last resort (behind your own Nginx, set X-Real-IP $remote_addr).
 */
export function clientIp(req: Request): string {
  const h = req.headers;
  const ip = h.get("x-vercel-forwarded-for") || h.get("x-real-ip") || h.get("x-forwarded-for")?.split(",")[0] || "unknown";
  return ip.trim().slice(0, 64);
}
