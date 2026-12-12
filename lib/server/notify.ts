import "server-only";
import { db } from "./supabase";
import type { BookingRow } from "./mappers";
import { sendMail } from "./email";
import { optionalEnv } from "./env";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-25" + "10:00" -> "25 Oct 2026, 10:00 AM" (both are the clinic's local date/time). */
export function formatSlot(date: string, time: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${d} ${MONTHS[m - 1]} ${y}, ${h12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
}

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ATTEMPTS = 3;

/** Kept so older call sites keep working: doctor alerts are sent by e-mail. */
export async function notifyDoctor(bookingId: string): Promise<void> {
  await notifyDoctorEmail(bookingId);
}

/**
 * Email the doctor that a booking is paid (or free). Never throws.
 * PRIVACY (data minimisation): the e-mail goes through a third-party provider, so it carries NO patient
 * name, phone, service or reason — only the booking reference, the slot and the amount. The doctor opens
 * the login-protected Doctor Panel for the details.
 * Reliability: up to 3 attempts (1.5 s, 3 s back-off). If all fail the error is saved in bookings.notify_error,
 * the Doctor Panel shows a warning, and the daily /api/cron/notify-retry job tries again.
 */
export async function notifyDoctorEmail(bookingId: string): Promise<void> {
  const supabase = db();
  try {
    const { data } = await supabase.from("bookings").select("*").eq("id", bookingId).maybeSingle();
    const b = data as BookingRow | null;
    if (!b || b.doctor_notified_at) return;
    if (b.payment_status !== "paid") return; // never announce a booking that is not paid

    const panel = optionalEnv("APP_URL")?.replace(/\/$/, "");
    const text = [
      b.amount_paise > 0 ? "New booking - PAID online." : "New booking (free consultation).",
      "",
      `Ref: ${b.ref}`,
      `When: ${formatSlot(b.booking_date, b.booking_time.slice(0, 5))}`,
      `Amount: ${rupees(b.amount_paise)}`,
      "",
      `Patient details are in the Doctor Panel${panel ? `: ${panel}/doctor` : "."}`,
    ].join("\n");

    let lastError = "";
    let sent = false;
    for (let attempt = 1; attempt <= ATTEMPTS && !sent; attempt++) {
      try {
        await sendMail(`New paid booking - ${b.ref}`, text);
        sent = true;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        console.error(`[notify] email attempt ${attempt}/${ATTEMPTS} failed:`, lastError);
        if (attempt < ATTEMPTS) await sleep(attempt * 1500);
      }
    }
    if (!sent) throw new Error(lastError || "email failed");

    await supabase.from("bookings").update({ doctor_notified_at: new Date().toISOString(), notify_error: null }).eq("id", b.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[notify] email failed:", msg);
    await supabase.from("bookings").update({ notify_error: msg.slice(0, 300) }).eq("id", bookingId);
  }
}

/** Daily safety net: re-send alerts for bookings paid 10 min – 3 days ago that were never delivered. */
export async function retryPendingNotifications(): Promise<{ checked: number }> {
  const supabase = db();
  const newest = new Date(Date.now() - 10 * 60 * 1000).toISOString(); // skip ones still being sent right now
  const oldest = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase.from("bookings").select("id")
    .eq("payment_status", "paid").is("doctor_notified_at", null)
    .gt("paid_at", oldest).lt("paid_at", newest).limit(20);
  if (error) { console.error("[notify] retry lookup:", error.message); return { checked: 0 }; }
  for (const r of data ?? []) await notifyDoctorEmail(r.id as string);
  return { checked: data?.length ?? 0 };
}
