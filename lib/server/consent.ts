import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { HttpError } from "./http";
import { optionalEnv } from "./env";

/** Bump when the Privacy Policy changes materially; users are then asked to accept again. */
export const CONSENT_VERSION = "2026-11";

export type Consent = { version?: string; at?: string };

/** Only SUCCESSFUL consent checks are cached (5 min) so we do not call Clerk on every request. */
const okCache = new Map<string, number>();
const TTL_MS = 5 * 60_000;

export async function readConsent(userId: string): Promise<Consent | undefined> {
  const user = await (await clerkClient()).users.getUser(userId);
  return (user.privateMetadata as { consent?: Consent } | undefined)?.consent;
}

export function forgetConsentCache(userId: string): void { okCache.delete(userId); }

/**
 * DPDP Act: health data may only be processed after the person has agreed to the current Privacy Policy.
 * Enforced on the server (not just in the UI) for every route that STORES health data.
 * Set ENFORCE_CONSENT=false only to switch it off temporarily (e.g. while migrating existing users).
 */
export async function requireConsent(userId: string): Promise<void> {
  if (optionalEnv("ENFORCE_CONSENT") === "false") return;
  const exp = okCache.get(userId);
  if (exp && exp > Date.now()) return;
  const c = await readConsent(userId);
  if (c?.version !== CONSENT_VERSION) {
    throw new HttpError(403, "CONSENT_REQUIRED", "Please accept the Privacy Policy on your Profile page to continue.");
  }
  okCache.set(userId, Date.now() + TTL_MS);
}
