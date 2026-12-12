# AayuMarg - Security audit & hardening (December 2026)

Scope: the whole repo. The zip was already partly hardened (CSP, Upstash limits, HMAC checks, magic-byte uploads). This round fixes what was left.

## 1. Audit summary
| Sev | Area | Finding | Status |
|---|---|---|---|
| High | Dependencies | `next@16.4.3` had 7 advisories (`npm audit`) | Fixed: `next@16.5.1`, audit = 0 vulnerabilities |
| High | DPDP | Consent only checked in the browser; API stored health data without it | Fixed: server-side `requireConsent` on bookings / vitals / documents; `DELETE /api/users/consent` to withdraw |
| Med | Prescriptions | Owner check + `upsert` was not atomic (two doctors racing on one `rx_ref`) | Fixed: update-by-owner / insert, conflict -> 403 |
| Med | Rate limit | `/api/auth/me`, webhook and cron had none; `x-forwarded-for` was spoofable off-Vercel | Fixed; IP now from `x-vercel-forwarded-for` / `x-real-ip` |
| Med | CSRF | Only `Origin` was checked | Added `Sec-Fetch-Site: cross-site` block |
| Med | Config | `NEXT_PUBLIC_USE_MOCKS=true` copied from `.env.example` could put health data in browser storage on the live site | Production Vercel build now refuses to build |
| Low | DoS | JSON bodies unbounded | 300 KB cap (413) |
| Low | Headers | No COOP/CORP | Added `Cross-Origin-Opener-Policy: same-origin-allow-popups` (keeps Razorpay popup working), `CORP: same-origin` on `/api` |
| Low | DB | Browser roles relied on RLS only | `migration_security.sql`: revoke anon/authenticated, bucket limits, constraints |
| Low | Cleanup | `skills-lock.json` (dev tool file) | Removed |
| Info | Verified OK | Secrets: only `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is public; service-role key is server-only; no CORS headers; Razorpay amount comes from the DB, HMAC + provider re-fetch on verify, webhook signature timing-safe; every query is filtered by Clerk user id; doctor role from Clerk `publicMetadata`; no analytics / session replay found | - |

**Not found / not applicable:** no password hashing exists (Clerk handles credentials), so no argon2/bcrypt change. No subscription flow, so no cancellation dark patterns.

**Known, accepted or for you to decide**
1. CSP keeps `'unsafe-inline'` scripts (Next.js + Clerk need it). A nonce-based CSP is the next step.
2. Any doctor account sees **all** bookings (single clinic model). Per-category doctor scoping would need a schema change - not done.
3. Slot capacity check is count-then-insert; a very tight race could double-book a slot (not a security issue; not changed).
4. Minors: the app cannot verify a guardian; it shows the guardian wording only. Erasure requests still go by e-mail (payments/medical records may need legal retention).
5. Git-history secret scan: **not possible** - the zip has no `.git`. Run `npx gitleaks detect` (or `trufflehog git file://.`) in your real repo, and rotate any key that ever appeared in a commit.
6. TLS P-384: **cannot be done inside the app on Vercel** - see `docs/TLS_P384_AND_PQ.md`.
7. Hybrid ML-KEM is applied to **prescriptions** only (opt-in). Vitals/profile/documents/booking reasons are RLS-protected plain data.

Tested here: `tsc --noEmit`, `next build`, `npm audit` (0), hybrid encrypt/decrypt + tamper + wrong-context + rotation tests, and a live smoke test (webhook without signature -> 400, cross-site -> 403, cron without secret -> 503, headers present). **Not tested:** real Clerk/Supabase/Razorpay calls (no keys here) - use the checklist in section 3.

## 2. Files changed
New: `lib/server/consent.ts`, `lib/server/pqcrypto.ts`, `scripts/pq-keygen.mjs`, `scripts/check-tls.mjs`, `supabase/migration_security.sql`, `docs/TLS_P384_AND_PQ.md`, `SECURITY.md`
Edited: `package.json` / lock (next 16.5.1, `@noble/post-quantum`, scripts), `next.config.ts`, `.env.example`, `API_CONTRACT.md`, `lib/server/{http,validation,rateLimit,mappers}.ts`, `lib/api/client.ts`, `app/api/{auth/me,users/consent,bookings,vitals,documents,prescriptions,doctor/bookings,webhooks/razorpay,cron/notify-retry}/route.ts`
Removed: `skills-lock.json`

## 3. After you get the zip
```bash
unzip Minor-secured-hardened.zip && cd Minor-main
npm install            # lockfile already updated
npm run audit:prod     # expect 0 vulnerabilities
npm run typecheck && npm run build   # needs the env vars below (Clerk keys at least)
```
**Env variables** (Vercel -> Project -> Settings -> Environment Variables; locally `.env.local`)
| Name | Where from | Public? |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk dashboard -> API keys | only the publishable key |
| `NEXT_PUBLIC_USE_MOCKS` | set `false` | yes (not secret) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase -> Project Settings -> API | server only |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay -> Account & Settings -> API Keys (test first, then live) | server only |
| `RAZORPAY_WEBHOOK_SECRET` | you invent it (30+ random chars: `openssl rand -hex 32`); paste the same in Razorpay -> Webhooks (event `payment.captured`, URL `https://DOMAIN/api/webhooks/razorpay`) | server only |
| `APP_URL` | your final domain, no trailing slash | server only |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash console -> your Redis -> REST API | server only |
| `CRON_SECRET` | `openssl rand -hex 32` | server only |
| `BREVO_API_KEY`, `EMAIL_FROM`, `NOTIFY_EMAIL_TO` (or Gmail fallback) | Brevo / your mail setup | server only |
| `PQ_ACTIVE_KID`, `PQ_KEYRING_PUBLIC`, `PQ_KEYRING_PRIVATE` (optional) | run `npm run pq:keygen`, paste the 3 lines; back up the private one | server only |
| `ENFORCE_CONSENT` | leave empty | - |

**Rotate keys** if any secret was ever in a zip/chat/commit: Razorpay (regenerate key, update env, redeploy, update webhook secret), Supabase (service-role key reset), Clerk (roll secret key), Upstash (reset token), Brevo (new API key). Do it in test mode first, then live.

**Database:** Supabase -> SQL Editor -> run `supabase/migration_security.sql` (safe to re-run). It only revokes browser-role access, so the app is unaffected.

**Existing users and consent:** users who never ticked the Privacy checkbox will get "Please accept the Privacy Policy on your Profile page" when booking / saving vitals / uploading. That is intentional (DPDP). If you need a grace period, set `ENFORCE_CONSENT=false` temporarily.

**TLS P-384 / hybrid PQ:** follow `docs/TLS_P384_AND_PQ.md`; verify with `npm run check:tls -- your-domain.com --require-p384`.

**Verify before going live (test keys):** sign in -> accept consent on Profile -> book -> pay with Razorpay test card -> booking becomes Confirmed and doctor email arrives -> close the tab mid-payment and confirm the webhook confirms it -> doctor login can save a prescription (and, if PQ keys are set, the `data` column in Supabase shows `_enc: "AMK1"` while the app still displays it) -> a non-doctor gets 403 on `/api/doctor/bookings` -> check headers at securityheaders.com -> only then switch to live Razorpay keys.
