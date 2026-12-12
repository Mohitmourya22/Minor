#!/usr/bin/env node
// Verifies what a live site actually presents over TLS.
// Usage: npm run check:tls -- your-domain.com [--port 443] [--require-p384] [--require-hybrid]
//   --require-p384    exit 1 unless the server CERTIFICATE key is ECDSA secp384r1 (P-384)
//   --require-hybrid  exit 1 unless the negotiated key exchange is a post-quantum hybrid (e.g. X25519MLKEM768)
// Note: the key-exchange group Node can OFFER depends on its OpenSSL (hybrid groups need OpenSSL >= 3.5, i.e. Node 24+).
import tls from "node:tls";

const args = process.argv.slice(2);
const host = args.find((a) => !a.startsWith("--"));
const port = Number(args[args.indexOf("--port") + 1]) || 443;
if (!host) { console.error("Usage: npm run check:tls -- <host> [--require-p384] [--require-hybrid]"); process.exit(2); }

function probe(opts) {
  return new Promise((resolve) => {
    const s = tls.connect({ host, port, servername: host, minVersion: "TLSv1.2", timeout: 10000, ...opts }, () => {
      const cert = s.getPeerCertificate();
      let eph = {}; try { eph = s.getEphemeralKeyInfo(); } catch { /* not available */ }
      const out = {
        ok: true, protocol: s.getProtocol(), cipher: s.getCipher()?.name, authorized: s.authorized, authError: s.authorizationError || null,
        certKeyType: cert.asn1Curve ? "ECDSA" : "RSA", certCurve: cert.nistCurve || cert.asn1Curve || null, certBits: cert.bits,
        issuer: cert.issuer?.O || cert.issuer?.CN, validTo: cert.valid_to, keyExchange: eph.name ? `${eph.type} ${eph.name}` : "n/a",
      };
      s.end(); resolve(out);
    });
    s.on("error", (e) => resolve({ ok: false, error: e.message }));
    s.on("timeout", () => { s.destroy(); resolve({ ok: false, error: "timeout" }); });
  });
}

const main = await probe({});
console.log(`\n${host}:${port}`, main);
if (!main.ok) process.exit(1);

let failed = false;
const fail = (m) => { console.log("FAIL:", m); failed = true; };
if (main.protocol !== "TLSv1.3") console.log("WARN: TLS 1.3 was not negotiated:", main.protocol);
if (!main.authorized) fail(`certificate not trusted: ${main.authError}`);
if (args.includes("--require-p384") && !(main.certKeyType === "ECDSA" && /384/.test(String(main.certCurve)))) {
  fail(`certificate key is ${main.certKeyType} ${main.certCurve ?? main.certBits}, expected ECDSA secp384r1 (P-384)`);
}
if (args.includes("--require-hybrid") && !/MLKEM|KYBER/i.test(main.keyExchange)) {
  fail(`key exchange is "${main.keyExchange}", expected a post-quantum hybrid group (X25519MLKEM768 / SecP384r1MLKEM1024)`);
}

// Does the server also accept a P-384-only key exchange? (useful for Nginx ssl_ecdh_curve checks)
const p384 = await probe({ ecdhCurve: "secp384r1", maxVersion: "TLSv1.3" });
console.log("P-384-only key exchange offer:", p384.ok ? `accepted (${p384.keyExchange})` : `refused (${p384.error})`);

console.log(failed ? "\nRESULT: FAIL" : "\nRESULT: OK");
process.exit(failed ? 1 : 0);
