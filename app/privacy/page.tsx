import type { Metadata } from 'next'
import Link from 'next/link'
import Footer from '../../components/Footer'
import { SITE } from '../../lib/site'

export const metadata: Metadata = { title: 'Privacy Policy' }

// NOTE: plain-language DRAFT for the DPDP Act, 2023. Have a lawyer review it before relying on it.
export default function PrivacyPage() {
  return (
    <main className="main">
      <div className="eyebrow"><Link href="/">← {SITE.name}</Link></div>
      <h1 className="h1">Privacy Policy</h1>
      <p className="sub">How {SITE.name} collects, uses and protects your personal and health information.</p>

      <div className="card" style={{ marginTop: 24, lineHeight: 1.75 }}>
        <h2>What we collect</h2>
        <p>Profile details (name, age, gender, phone, emergency contact, address), health vitals you enter, medical documents you upload, booking details (service, date and time, WhatsApp number, reason for visit), payment status, and prescriptions written for you.</p>

        <h2>Why we use it</h2>
        <p>Only to run your account, book and manage consultations, take payments, let your doctor treat you, and contact you about your booking. We do not sell your data and we do not use it for advertising. We do not use session-replay or advertising trackers.</p>

        <h2>Who can see it</h2>
        <p>You, and the doctors of {SITE.name} for the bookings and prescriptions that concern you. Our service providers process data only to run the service: Clerk (sign-in), Supabase (database and private file storage), Razorpay (payments) and an e-mail provider (booking alerts that contain only a booking reference, time and amount).</p>

        <h2>How we protect it</h2>
        <p>Encrypted connections, private file storage, per-user access checks on every request, role-based access for doctors, rate limiting and upload checks.</p>

        <h2>How long we keep it</h2>
        <p>While your account is active, and for as long as the law requires for payment and medical records. You can delete your documents and vitals yourself in the app.</p>

        <h2>Your rights</h2>
        <p>You may ask to access, correct or erase your data, withdraw your consent, or nominate someone to exercise these rights on your behalf. Write to <a href={`mailto:${SITE.email}`}>{SITE.email}</a>; this address is also our grievance contact. If you are not satisfied you may complain to the Data Protection Board of India.</p>

        <h2>Children</h2>
        <p>If the patient is under 18, a parent or legal guardian must create the account and give consent on the child’s behalf.</p>

        <h2>Changes</h2>
        <p>If this policy changes materially we will ask you to accept it again.</p>
      </div>
      <Footer />
    </main>
  )
}
