import { timingSafeEqual } from "node:crypto";
import { HttpError, json, route } from "@/lib/server/http";
import { optionalEnv } from "@/lib/server/env";
import { retryPendingNotifications } from "@/lib/server/notify";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";

export const maxDuration = 60;

/**
 * Called by Vercel Cron (see vercel.json). Vercel sends `Authorization: Bearer <CRON_SECRET>`
 * automatically when the CRON_SECRET environment variable is set. Without the secret nothing runs.
 */
export const GET = route(async (req) => {
  await rateLimit("cron", clientIp(req), 10, 60); // blunts secret-guessing
  const secret = optionalEnv("CRON_SECRET");
  if (!secret) throw new HttpError(503, "UNAVAILABLE", "Not configured.");
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  if (given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(401, "UNAUTHORIZED", "Unauthorized.");
  return json(await retryPendingNotifications());
});
