import "server-only";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { HttpError, unauthorized } from "./http";
import { rateLimit } from "./rateLimit";

/** userId -> expiry (ms). Only SUCCESSFUL doctor checks are cached, for 60 s, to avoid a Clerk API call on every request. */
const doctorCache = new Map<string, number>();
const TTL_MS = 60_000;

/**
 * Only a signed-in user whose Clerk "Public metadata" says {"role":"doctor"} gets through.
 * (publicMetadata can only be changed from the Clerk Dashboard / backend, never by the user.)
 * This is the REAL protection — hiding the page link is just cosmetic.
 * Returns the doctor's Clerk user id. A removed role takes effect within 60 seconds.
 */
export async function requireDoctor(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw unauthorized();
  await rateLimit("doctor-api", userId, 120, 60);

  const exp = doctorCache.get(userId);
  if (exp && exp > Date.now()) return userId;
  doctorCache.delete(userId);

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  if ((user.publicMetadata as { role?: string } | undefined)?.role !== "doctor") {
    throw new HttpError(403, "FORBIDDEN", "This area is only for doctors.");
  }
  doctorCache.set(userId, Date.now() + TTL_MS);
  return userId;
}
