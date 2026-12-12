import "server-only";
import nodemailer from "nodemailer";
import { optionalEnv, requireEnv } from "./env";

/**
 * Doctor alert emails.
 *
 * Provider order:
 *   1. Brevo (HTTPS API, free plan = 300 emails/day)  -> used when BREVO_API_KEY is set
 *   2. Gmail SMTP (App Password)                       -> fallback / local dev
 *
 * Why the Brevo API and not SMTP: it is a plain HTTPS call (works on Vercel, no blocked SMTP
 * ports, no Gmail "suspicious sign-in" lockouts), has a hard timeout, and Brevo keeps a log of
 * every send (Brevo dashboard -> Transactional -> Logs).
 *
 * The sender (EMAIL_FROM) must be a VERIFIED sender in Brevo. Use an address on your own
 * authenticated domain (e.g. no-reply@aayumarg.com). A @gmail.com sender is rewritten by Brevo and
 * usually lands in spam.
 */

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";
const TIMEOUT_MS = 10_000;

function recipients(fallback: string): { email: string }[] {
  const raw = optionalEnv("NOTIFY_EMAIL_TO") || fallback;
  return raw.split(",").map((s) => s.trim()).filter(Boolean).map((email) => ({ email }));
}

async function sendViaBrevo(subject: string, text: string): Promise<void> {
  const apiKey = requireEnv("BREVO_API_KEY");
  const senderEmail = requireEnv("EMAIL_FROM");
  const to = recipients("");
  if (to.length === 0) throw new Error("Missing environment variable: NOTIFY_EMAIL_TO");

  const res = await fetch(BREVO_URL, {
    method: "POST",
    headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: optionalEnv("EMAIL_FROM_NAME") || "AayuMarg", email: senderEmail },
      to,
      subject,
      textContent: text,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Brevo ${res.status}: ${detail.slice(0, 300)}`);
  }
}

async function sendViaGmail(subject: string, text: string): Promise<void> {
  const user = requireEnv("GMAIL_USER");
  const pass = requireEnv("GMAIL_APP_PASSWORD").replace(/\s/g, ""); // Google shows it with spaces
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });
  await transporter.sendMail({ from: `AayuMarg <${user}>`, to: optionalEnv("NOTIFY_EMAIL_TO") || user, subject, text });
}

/** Send a plain-text alert to the doctor. Throws on failure (notify.ts catches and records it). */
export async function sendMail(subject: string, text: string): Promise<void> {
  if (optionalEnv("BREVO_API_KEY")) {
    try {
      await sendViaBrevo(subject, text);
      return;
    } catch (e) {
      // Brevo down / daily cap hit / sender not verified: try Gmail if it is configured, else surface the error.
      if (!optionalEnv("GMAIL_USER") || !optionalEnv("GMAIL_APP_PASSWORD")) throw e;
      console.error("[email] Brevo failed, falling back to Gmail:", e instanceof Error ? e.message : e);
    }
  }
  await sendViaGmail(subject, text);
}
