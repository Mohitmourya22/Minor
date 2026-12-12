import type { NextConfig } from 'next'

const isProd = process.env.NODE_ENV === 'production'

/** A NEXT_PUBLIC_ variable is shipped to every visitor's browser - refuse to build if a secret-looking one exists. */
for (const k of Object.keys(process.env)) {
  if (/^NEXT_PUBLIC_.*(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD)/i.test(k)) {
    throw new Error(`Refusing to build: ${k} would be exposed to the browser. Remove the NEXT_PUBLIC_ prefix.`)
  }
}

/** Demo mode keeps health data in the visitor's browser. Never let it reach the live production site by accident. */
if (process.env.VERCEL_ENV === 'production' && process.env.NEXT_PUBLIC_USE_MOCKS === 'true') {
  throw new Error('Refusing to build: NEXT_PUBLIC_USE_MOCKS=true on a PRODUCTION deploy. Set it to false (or remove it).')
}

/** Clerk's own sign-in host, decoded from the publishable key (pk_live_… = base64 of "clerk.your-domain.com$"). */
function clerkHost(): string | null {
  const m = (process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || '').match(/^pk_(?:live|test)_(.+)$/)
  if (!m) return null
  try {
    const h = Buffer.from(m[1], 'base64').toString('utf8').replace(/\$$/, '')
    return /^[a-z0-9.-]+$/i.test(h) ? `https://${h}` : null
  } catch { return null }
}
const clerk = clerkHost()
const extra = (list: string[]) => [...list, ...(clerk ? [clerk] : [])].join(' ')

/**
 * Content-Security-Policy. ENFORCED in production (blocks injected / third-party scripts = XSS defence).
 * 'unsafe-inline' stays because Next.js and Clerk inject small inline scripts; 'unsafe-eval' is only allowed in dev.
 * If login or payment ever breaks after a deploy, set CSP_REPORT_ONLY=true (log-only mode) and read the browser
 * console (F12) for the blocked host, then add it below.
 */
const csp = [
  "default-src 'self'",
  `script-src ${extra(["'self'", "'unsafe-inline'", ...(isProd ? [] : ["'unsafe-eval'"]), 'https://checkout.razorpay.com', 'https://*.razorpay.com', 'https://*.clerk.accounts.dev', 'https://*.clerk.com', 'https://challenges.cloudflare.com'])}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${extra(["'self'", 'data:', 'blob:', 'https://*.razorpay.com', 'https://img.clerk.com', 'https://*.clerk.com'])}`,
  "font-src 'self' data: https://*.razorpay.com",
  `connect-src ${extra(["'self'", 'https://api.razorpay.com', 'https://*.razorpay.com', 'https://lumberjack.razorpay.com', 'https://*.clerk.accounts.dev', 'https://*.clerk.com'])}`,
  `frame-src ${extra(['https://api.razorpay.com', 'https://checkout.razorpay.com', 'https://*.razorpay.com', 'https://challenges.cloudflare.com', 'https://*.clerk.accounts.dev'])}`,
  "worker-src 'self' blob:",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ')

const enforce = isProd && process.env.CSP_REPORT_ONLY !== 'true'

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), interest-cohort=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' }, // allow-popups keeps Razorpay / Clerk popups working
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
  { key: enforce ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only', value: csp },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false, // never ship source code to visitors

  experimental: {
    // Set by the Next.js security upgrade agent (16.4.0 → 16.4.3)
    agentUpgrade: 'security',
  },

  // Only Clerk profile pictures are loaded from outside; every other image is local.
  // (Allowing "**" would let anyone use our server as an image proxy.)
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'img.clerk.com' },
    ],
  },

  // CORS: the API is same-origin only. No Access-Control-Allow-* header is ever sent, so other websites
  // cannot read API responses from a visitor's browser. (State-changing calls are also checked in lib/server/http.ts.)
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'no-store' }, { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' }] },
    ]
  },
}

export default nextConfig
