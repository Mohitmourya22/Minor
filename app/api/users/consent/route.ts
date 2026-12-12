import { z } from "zod";
import { clerkClient } from "@clerk/nextjs/server";
import { requireUserId } from "@/lib/server/auth";
import { rateLimit } from "@/lib/server/rateLimit";
import { json, route } from "@/lib/server/http";
import { parseBody } from "@/lib/server/validation";
import { CONSENT_VERSION, forgetConsentCache, readConsent } from "@/lib/server/consent";

/** DPDP Act: record WHO agreed to the privacy policy / health-data processing, and WHEN. Stored in Clerk private metadata (server-only). */
export const GET = route(async () => {
  const userId = await requireUserId();
  const c = await readConsent(userId);
  return json({ accepted: c?.version === CONSENT_VERSION, version: CONSENT_VERSION, at: c?.at ?? null });
});

export const POST = route(async (req) => {
  const userId = await requireUserId();
  await rateLimit("consent", userId, 10, 600);
  await parseBody(req, z.object({ accepted: z.literal(true) }));
  const client = await clerkClient();
  await client.users.updateUserMetadata(userId, {
    privateMetadata: { consent: { version: CONSENT_VERSION, at: new Date().toISOString() } },
  });
  forgetConsentCache(userId);
  return json({ accepted: true, version: CONSENT_VERSION });
});

/** DPDP Act: the person can withdraw consent as easily as they gave it. Stored data is not deleted here (see SECURITY.md). */
export const DELETE = route(async () => {
  const userId = await requireUserId();
  await rateLimit("consent", userId, 10, 600);
  const client = await clerkClient();
  await client.users.updateUserMetadata(userId, { privateMetadata: { consent: null } });
  forgetConsentCache(userId);
  console.info(`[audit] consent withdrawn user=${userId}`);
  return json({ accepted: false, version: CONSENT_VERSION });
});
