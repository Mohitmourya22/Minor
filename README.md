# AayuMarg — "We care"

AayuMarg is a calm digital space for families to manage a care profile, health vitals, medical records and OPD healthcare bookings. Patients book and pay online with **Razorpay** (UPI, cards, netbanking, wallets); the doctor gets an email and manages every booking from a private **Doctor Panel**.

## Features
- **Care profile** — name, age, gender, phone, emergency contact (name + number), state / city / pincode / address (India), with strict validation on the browser *and* the server.
- **Vitals Vault** — BP, heart rate, SpO₂, temperature, sugar, weight, with realistic-range checks.
- **Medical records** — private file storage per user.
- **Healthcare booking** — OPD categories, WhatsApp number collected before payment, booking only from **2 hours ahead** (IST), reason limited to 150 words and sanitised.
- **Razorpay payments** — server-side order, signature + payment-status verification, webhook safety net; booking confirms automatically.
- **Doctor Panel (`/doctor`)** — all bookings, patient details, WhatsApp chat link, Razorpay payment IDs. Doctors only.
- **Family care** — switch between family members.

## Tech stack
Next.js (App Router) · React · TypeScript · Clerk (auth) · Supabase (database + private storage) · Brevo API or Nodemailer/Gmail (email alerts) · zod (server validation) · lucide-react · plain CSS design tokens (`app/globals.css`).

## Installation
```bash
git clone https://github.com/Mohitmourya22/Minor.git
cd Minor
npm install
cp .env.example .env.local     # then fill in the values (see below)
npm run dev
```
Open http://localhost:3000. Node.js 20.9+ recommended.

## Environment variables
Full list with comments in `.env.example`. Add the same names on Vercel (Project → Settings → Environment Variables).

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk login |
| `NEXT_PUBLIC_USE_MOCKS` | `true` = demo mode (browser storage). `false` = real backend (**required for the Doctor Panel**) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Database + file storage (server only, never `NEXT_PUBLIC_`) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay (test keys `rzp_test_…` first, live `rzp_live_…` later). Secrets are server only |
| `APP_URL` | Your site address |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | Booking alert emails via Brevo (free 300/day). `EMAIL_FROM` must be a verified sender on your own domain |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Fallback e-mail (used only if Brevo is not set or fails) |
| `NOTIFY_EMAIL_TO` | Who gets the alerts (comma-separated for several doctors) |
| `CRON_SECRET` | Protects `/api/cron/notify-retry` (daily re-send of undelivered alerts, see `vercel.json`) |
| `NEXT_PUBLIC_BOOKING_OPEN_HOUR`, `NEXT_PUBLIC_BOOKING_CLOSE_HOUR`, `SLOT_CAPACITY` | Clinic hours (IST, default 8–21) and bookings per category per slot (default 1) |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Shared rate limiting (without them a weaker per-instance limiter is used) |
| `CSP_REPORT_ONLY` | `true` = Content-Security-Policy in log-only mode (emergency switch) |

## Database setup (Supabase → SQL Editor)
Run once, in this order (all are safe to re-run; none of them changes existing doctor fees):
1. `supabase/schema.sql` — base tables (new project only)
2. `supabase/migration_upi.sql` — UPI payment columns
3. `supabase/migration_whatsapp.sql` — patient WhatsApp number on bookings
4. `supabase/migration_profile.sql` — emergency contact name/number, state, city, pincode on profiles
5. `supabase/migration_prescriptions.sql` — prescriptions table
6. `supabase/migration_razorpay.sql` — unique payment id + row-level security on every table

## Doctor Panel setup
1. The doctor signs up / logs in to the website once.
2. Clerk Dashboard → **Users** → the doctor → **Public metadata** → Edit, then save:
   ```json
   { "role": "doctor" }
   ```
3. The doctor logs out and in again; **Doctor Panel** appears in the menu (or open `/doctor`).

Access is enforced on the server (`lib/server/doctor.ts`): every `/api/doctor/*` call checks the Clerk role and returns 403 to everyone else. Hiding the menu link is only cosmetic.

## Booking & payment flow
1. Patient fills the OPD form (WhatsApp number required) → booking saved as **Awaiting payment** (the server sets the fee).
2. `POST /api/payments/order` creates a Razorpay order → Razorpay Checkout opens → patient pays.
3. `POST /api/payments/verify` re-checks the signature, asks Razorpay for the payment (right order, INR, captured, right amount) → booking becomes **Confirmed** and the doctor is emailed.
4. Safety net: Razorpay's webhook (`payment.captured`) confirms the booking even if the patient closes the tab after paying.

Mental / Sexual Health bookings are shown as "Confidential consultation" in emails; the reason is visible only inside the login-protected Doctor Panel.

## Validation rules (browser + server)
Shared rules live in `lib/validation/` and are re-checked on the server with zod (`lib/server/validation.ts`).
- **Name:** letters and spaces only, 2–50 characters.
- **Age:** whole number, 1–150.
- **Phone / emergency / WhatsApp:** 10-digit Indian mobile starting 6–9 (`+91` accepted for WhatsApp).
- **Pincode:** 6 digits, not starting with 0. **Address:** safe characters only.
- **Vitals:** BP 70–250 / 40–150 (upper > lower), HR 30–220, SpO₂ 70–100, temp 90–108 °F, sugar 20–600, weight 1–300 kg, date not in the future or older than a year.
- **Booking:** at least 2 hours ahead and within 90 days (IST); reason ≤ 150 words with no `< > { }` or script text.

## Architecture
```
app/              pages: landing, dashboard, profile, vitals, documents, booking, doctor
app/api/          server routes: users, vitals, documents, bookings, payments, doctor, pricing
components/       AppNav, Footer, States, BookingCategories, RazorpayPayPanel, ContactSoon, AuthTokenBridge
lib/api/          client.ts (only fetch), endpoints.ts, errors.ts
lib/services/     profile / vitals / documents / booking  (mock OR real API)
lib/validation/   shared validators (common, profile, vitals, booking)
lib/data/         india-locations.json (states + cities)
lib/server/       server-only code: auth, doctor guard, bookings, notify (email), validation, supabase
lib/hooks/        useProfile, useVitals, useDocuments, useBooking, useAiChat
lib/config/       env.ts
mocks/            demo-mode data
supabase/         schema.sql + migrations
proxy.ts          Clerk route protection (/dashboard /profile /vitals /documents /booking /doctor /prescription)
```
Data flow: `UI → hook → service → API client → Next.js API route → Supabase`.
With `NEXT_PUBLIC_USE_MOCKS=true` services use browser storage instead of the API.

## Authentication & privacy
- Clerk handles login; `AuthTokenBridge` sends the session token to the API client as a Bearer token.
- Every patient query is filtered by the signed-in user id; the database accepts no direct browser access.
- Medical files are stored in a **private** bucket.
- The Supabase service-role key and all secrets stay on the server.

## Deployment
Standard Next.js: `npm run build && npm start`, or deploy to Vercel with the environment variables above. Run the SQL migrations on the same Supabase project the live site uses.

## More docs
- [BACKEND_SETUP.md](BACKEND_SETUP.md) — backend details (the Razorpay / Twilio parts are no longer used; UPI mode is current).
- [API_CONTRACT.md](API_CONTRACT.md) — REST routes.

## Security & privacy (summary)
- **Access control:** every API call is tied to the signed-in Clerk user; every query is filtered by that id, so changing an id in a URL cannot reveal someone else's data. Doctor routes check the `doctor` role on the server.
- **Uploads:** PDF/JPG/PNG/WebP only; extension must match the real type (bytes are checked), `.php/.js/.html/.svg/...` anywhere in the name is refused, PDFs with JavaScript/embedded files and images carrying code are refused, private bucket, 100 files per user.
- **XSS:** React escapes output (no `dangerouslySetInnerHTML`), inputs are validated with zod on the server, an enforced Content-Security-Policy is sent in production.
- **CSRF/CORS:** no CORS headers (same-origin API); cross-site POST/PUT/DELETE is rejected.
- **Rate limiting:** every authenticated call has a per-user limit plus stricter limits on booking, payment, upload, etc.
- **E-mails** contain only the booking reference, slot and amount - no patient details.
- **Consent:** profile form needs the Privacy Policy tick; acceptance (version + time) is stored in Clerk private metadata. `/privacy` is a draft - have it reviewed by a lawyer.

## Known limitations
- Old UPI-QR bookings (`payment_status = 'submitted'`) can still be confirmed by hand in the Doctor Panel. When none are left, remove `app/api/doctor/confirm`, `confirmManualPayment` and the button.
- All doctors see all bookings (no per-category doctor split yet).
- No AI UI yet (service + hook are ready in `lib/ai/`).
- No cancellation / refund flow and no self-service 'delete my account' (DPDP erasure is handled by e-mail request for now).
