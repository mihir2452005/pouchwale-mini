import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Time-based one-time codes (RFC 6238: SHA-1, 6 digits, 30 seconds), the kind Google Authenticator, Microsoft
 * Authenticator, 1Password and Authy show. Node's built-in crypto only, no extra dependency.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD = 30;

/** A new secret: 20 random bytes as base32 (what authenticator apps expect). */
export function newTotpSecret() {
  const bytes = randomBytes(20);
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(s: string) {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of clean) {
    value = (value << 5) | ALPHABET.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / PERIOD);

/** The 6-digit code for one 30-second step. */
export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, "0");
}

/**
 * The step a code belongs to (this one, or one either side to allow for a phone's clock being a little off), or null.
 * A step at or before `lastStep` is refused, so a code that already logged in can't be used again.
 */
export function matchTotp(secret: string, code: string, lastStep: number | null) {
  const given = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(given)) return null;
  const now = currentStep();
  for (const step of [now, now - 1, now + 1]) {
    if (lastStep !== null && step <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(given))) return step;
  }
  return null;
}

/** The link authenticator apps open (also what a QR code would hold). */
export const totpUri = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`PouchWale Admin:${email}`)}?secret=${secret}&issuer=${encodeURIComponent("PouchWale Admin")}&algorithm=SHA1&digits=6&period=${PERIOD}`;
