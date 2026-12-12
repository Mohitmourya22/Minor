#!/usr/bin/env node
// Generates a hybrid X25519 + ML-KEM-768 keypair for lib/server/pqcrypto.ts.
// Usage:  npm run pq:keygen [-- k1]        (argument = key id, default "k1")
// Prints three env lines. Paste them into Vercel (Settings -> Environment Variables) as SERVER-ONLY secrets.
// NEVER commit the output and never prefix any of these names with NEXT_PUBLIC_.
import { generateKeyPairSync } from "node:crypto";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";

const kid = (process.argv[2] || "k1").replace(/[^\w-]/g, "");
const x = generateKeyPairSync("x25519");
const xp = x.publicKey.export({ format: "jwk" });
const xs = x.privateKey.export({ format: "jwk" });
const k = ml_kem768.keygen();
const b64u = (s) => Buffer.from(s, "base64url").toString("base64");
const b64 = (u8) => Buffer.from(u8).toString("base64");

const pub = { [kid]: { x25519: b64u(xp.x), mlkem768: b64(k.publicKey) } };
const priv = { [kid]: { x25519: b64u(xs.d), mlkem768: b64(k.secretKey) } };

console.log(`# ---- generated ${new Date().toISOString()} (key id: ${kid}) ----`);
console.log(`PQ_ACTIVE_KID=${kid}`);
console.log(`PQ_KEYRING_PUBLIC='${JSON.stringify(pub)}'`);
console.log(`PQ_KEYRING_PRIVATE='${JSON.stringify(priv)}'`);
console.error("\nKeep PQ_KEYRING_PRIVATE secret and back it up (password manager). Losing it = encrypted rows are unreadable.");
console.error("Rotating: generate a NEW id (e.g. k2), ADD it to both keyrings, switch PQ_ACTIVE_KID. Keep k1 in the private keyring.");
