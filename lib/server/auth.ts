import "server-only";
import { auth } from "@clerk/nextjs/server";
import { unauthorized } from "./http";
import { rateLimit } from "./rateLimit";

/**
 * The signed-in Clerk user id, or a 401. Works with both the Clerk cookie and the
 * `Authorization: Bearer <token>` header the frontend client sends.
 * Every database query MUST be filtered by this id — that is what keeps one
 * person's health data away from everyone else (nobody can change an id in the URL to read another user's data).
 * Also applies a generous per-user limit to EVERY authenticated API call (stricter per-route limits still apply).
 */
export async function requireUserId(): Promise<string> {
  const { userId } = await auth();
  if (!userId) throw unauthorized();
  await rateLimit("api", userId, 240, 60);
  return userId;
}
