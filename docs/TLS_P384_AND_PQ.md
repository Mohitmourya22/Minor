# TLS P-384 and post-quantum key exchange

**What the app can and cannot do.** On Vercel, TLS is terminated by Vercel's edge, not by this repo, so the certificate
curve and key-exchange groups cannot be set in code. The repo gives you `scripts/check-tls.mjs` (verification) and the
configs below for any host where *you* control TLS. Two different things:

| Thing | Protects against | How |
|---|---|---|
| Certificate key = ECDSA **P-384** (`secp384r1`) | stronger classical signature than P-256 | issue a P-384 certificate |
| Key exchange = **X25519MLKEM768** (hybrid) | "harvest now, decrypt later" recording of traffic | enable the hybrid group at the TLS terminator |

A P-384 certificate is *not* quantum-safe by itself; the hybrid key exchange is what covers recorded traffic.

## Option A - Vercel only
Vercel manages the certificate automatically and you cannot pick the curve. Custom certificates are, to my knowledge, a
paid/Enterprise feature - confirm in Vercel's current docs. Practical route: put your own proxy/CDN in front (B or C).
See what you get today: `npm run check:tls -- your-domain.com`

## Option B - Nginx in front (you control TLS)
1. P-384 certificate (Let's Encrypt supports it):
   `sudo certbot certonly --nginx -d your-domain.com --key-type ecdsa --elliptic-curve secp384r1`
2. Server block:
```nginx
server {
  listen 443 ssl http2;
  server_name your-domain.com;
  ssl_certificate     /etc/letsencrypt/live/your-domain.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;
  ssl_protocols TLSv1.3 TLSv1.2;
  # Hybrid PQ group needs nginx built against OpenSSL >= 3.5. On older OpenSSL delete X25519MLKEM768 or nginx won't start.
  ssl_ecdh_curve X25519MLKEM768:X25519:secp384r1;
  ssl_prefer_server_ciphers off;
  add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;
  location / {
    proxy_pass https://YOUR-PROJECT.vercel.app;      # or http://127.0.0.1:3000 for `next start`
    proxy_set_header Host YOUR-PROJECT.vercel.app;
    proxy_set_header X-Real-IP $remote_addr;         # the app's rate limiter reads this
    proxy_set_header X-Forwarded-Proto https;
  }
}
```
3. `sudo nginx -t && sudo systemctl reload nginx`. Set `APP_URL` to the public domain; add it in Clerk and Razorpay.

## Option C - CDN (e.g. Cloudflare) in front
Hybrid PQ key exchange toward browsers is commonly on by default at large CDNs; certificate-curve choice depends on plan.
Verify with the commands below instead of assuming.

## Verify
```bash
npm run check:tls -- your-domain.com --require-p384
openssl s_client -connect your-domain.com:443 -groups X25519MLKEM768 </dev/null 2>/dev/null | grep -iE "group|Temp Key"   # OpenSSL >= 3.5
openssl s_client -connect your-domain.com:443 </dev/null 2>/dev/null | openssl x509 -noout -text | grep -E "Public Key Algorithm|ASN1 OID"   # expect secp384r1
```
`--require-hybrid` only works on Node 24+ (OpenSSL 3.5); on Node 22 use the `openssl` command.

## Application-layer hybrid ML-KEM (in this repo)
`lib/server/pqcrypto.ts` seals prescriptions: X25519 + ML-KEM-768 -> HKDF-SHA256 -> AES-256-GCM (AAD binds key id + prescription ref).
- Protects **stored** data if the database or a backup leaks, because the private keyring lives in a different secret.
- The app server holds the private keys when it reads, so this does not stop a full server compromise.
- AES-256 is already quantum-resistant; the hybrid KEM keeps the key wrapping safe if either X25519 or ML-KEM is later broken.
