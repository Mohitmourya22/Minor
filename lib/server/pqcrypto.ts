import "server-only";
import {
  createCipheriv, createDecipheriv, createPrivateKey, createPublicKey,
  diffieHellman, generateKeyPairSync, hkdfSync, randomBytes,
} from "node:crypto";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { optionalEnv } from "./env";

/**
 * Hybrid post-quantum envelope encryption ("AMK1").
 *
 *   KEM      = X25519 (classical, node:crypto)  +  ML-KEM-768 (FIPS 203, @noble/post-quantum)
 *   KDF      = HKDF-SHA-256 over  ss_x25519 || ss_mlkem   (salt binds both ciphertexts + recipient key)
 *   Cipher   = AES-256-GCM, AAD = "AMK1|<key id>|<context>"
 *
 * The data stays secret unless an attacker breaks BOTH X25519 and ML-KEM-768 (harvest-now-decrypt-later safe).
 * Writing needs only the PUBLIC keyring; reading needs the PRIVATE keyring. Keep the private keyring in a
 * separate secret scope from the database so a database / backup leak alone reveals nothing.
 *
 * Opt-in: if PQ_KEYRING_PUBLIC / PQ_ACTIVE_KID are not set, nothing is encrypted and the app behaves as before.
 * Rows written before you enabled it stay readable (plain JSON is passed through untouched).
 *
 * Env (generate with `npm run pq:keygen`):
 *   PQ_ACTIVE_KID        key id used for NEW writes, e.g. "k1"
 *   PQ_KEYRING_PUBLIC    JSON {"k1":{"x25519":"<b64>","mlkem768":"<b64>"}}
 *   PQ_KEYRING_PRIVATE   same shape with the private halves (needed to READ). Keep old kids here after rotating.
 */

const SCHEME = "AMK1";
const X_LEN = 32;
const KEM_PUB_LEN = 1184;
const KEM_SEC_LEN = 2400;
const KEM_CT_LEN = 1088;

export interface PqEnvelope {
  _enc: typeof SCHEME;
  kid: string;
  epk: string;  // ephemeral X25519 public key (b64)
  kem: string;  // ML-KEM-768 ciphertext (b64)
  iv: string;
  tag: string;
  ct: string;
}

type Ring = Record<string, { x25519: string; mlkem768: string }>;

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const unb64 = (s: string, len: number, what: string) => {
  const b = Buffer.from(s, "base64");
  if (b.length !== len) throw new Error(`PQ: ${what} must be ${len} bytes`);
  return b;
};

function readRing(name: string): Ring | null {
  const raw = optionalEnv(name);
  if (!raw) return null;
  try { return JSON.parse(raw) as Ring; } catch { throw new Error(`PQ: ${name} is not valid JSON`); }
}

/** True when new data should be sealed (public keyring + active key id are configured). */
export function pqEncryptionEnabled(): boolean {
  return !!(optionalEnv("PQ_KEYRING_PUBLIC") && optionalEnv("PQ_ACTIVE_KID"));
}

export function isPqEnvelope(v: unknown): v is PqEnvelope {
  return !!v && typeof v === "object" && (v as { _enc?: unknown })._enc === SCHEME;
}

const xPub = (raw: Buffer) => createPublicKey({ key: { kty: "OKP", crv: "X25519", x: raw.toString("base64url") }, format: "jwk" });
const xPriv = (priv: Buffer, pub: Buffer) =>
  createPrivateKey({ key: { kty: "OKP", crv: "X25519", d: priv.toString("base64url"), x: pub.toString("base64url") }, format: "jwk" });

function deriveKey(ssX: Buffer, ssK: Uint8Array, epk: Buffer, kemCt: Uint8Array, recipientX: Buffer, kid: string): Buffer {
  const salt = Buffer.concat([epk, kemCt, recipientX]);
  const info = Buffer.from(`AayuMarg/${SCHEME}/X25519+ML-KEM-768/AES-256-GCM|${kid}`);
  return Buffer.from(hkdfSync("sha256", Buffer.concat([ssX, ssK]), salt, info, 32));
}

const aadOf = (kid: string, context: string) => Buffer.from(`${SCHEME}|${kid}|${context}`);

/** Encrypt a JSON value for the active key. `context` (e.g. "prescription:AM-RX-1") is bound to the ciphertext. */
export function sealJson(value: unknown, context: string): PqEnvelope {
  const kid = optionalEnv("PQ_ACTIVE_KID");
  const pub = readRing("PQ_KEYRING_PUBLIC")?.[kid ?? ""];
  if (!kid || !pub) throw new Error("PQ: active key id not found in PQ_KEYRING_PUBLIC");
  const rx = unb64(pub.x25519, X_LEN, "x25519 public key");
  const rk = unb64(pub.mlkem768, KEM_PUB_LEN, "ML-KEM-768 public key");

  const eph = generateKeyPairSync("x25519");
  const epk = Buffer.from(String(eph.publicKey.export({ format: "jwk" }).x), "base64url");
  const ssX = diffieHellman({ privateKey: eph.privateKey, publicKey: xPub(rx) });
  const { cipherText, sharedSecret } = ml_kem768.encapsulate(rk);

  const key = deriveKey(ssX, sharedSecret, epk, cipherText, rx, kid);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(aadOf(kid, context));
  const ct = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return { _enc: SCHEME, kid, epk: b64(epk), kem: b64(cipherText), iv: b64(iv), tag: b64(c.getAuthTag()), ct: b64(ct) };
}

/** Decrypt an envelope (needs PQ_KEYRING_PRIVATE). Throws on a wrong key, wrong context or tampering. */
export function openJson<T = unknown>(env: PqEnvelope, context: string): T {
  const priv = readRing("PQ_KEYRING_PRIVATE")?.[env.kid];
  const pub = readRing("PQ_KEYRING_PUBLIC")?.[env.kid];
  if (!priv || !pub) throw new Error(`PQ: no private key for kid "${env.kid}"`);
  const rx = unb64(pub.x25519, X_LEN, "x25519 public key");
  const epk = unb64(env.epk, X_LEN, "epk");
  const kemCt = unb64(env.kem, KEM_CT_LEN, "kem ciphertext");

  const ssX = diffieHellman({ privateKey: xPriv(unb64(priv.x25519, X_LEN, "x25519 private key"), rx), publicKey: xPub(epk) });
  const ssK = ml_kem768.decapsulate(kemCt, unb64(priv.mlkem768, KEM_SEC_LEN, "ML-KEM-768 private key"));

  const key = deriveKey(ssX, ssK, epk, kemCt, rx, env.kid);
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"));
  d.setAAD(aadOf(env.kid, context));
  d.setAuthTag(Buffer.from(env.tag, "base64"));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(env.ct, "base64")), d.final()]).toString("utf8")) as T;
}

/** Used by scripts/pq-keygen.mjs and tests: a fresh hybrid keypair. */
export function generateHybridKeypair() {
  const x = generateKeyPairSync("x25519");
  const xp = x.publicKey.export({ format: "jwk" });
  const xs = x.privateKey.export({ format: "jwk" });
  const k = ml_kem768.keygen();
  return {
    pub: { x25519: Buffer.from(String(xp.x), "base64url").toString("base64"), mlkem768: b64(k.publicKey) },
    priv: { x25519: Buffer.from(String(xs.d), "base64url").toString("base64"), mlkem768: b64(k.secretKey) },
  };
}
