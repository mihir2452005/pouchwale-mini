import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";

/**
 * Encrypts secrets (API keys of payment and OTP providers) before they are saved in the database.
 * The key comes from the SETTINGS_SECRET environment variable, never from the database, so a copy of the
 * database alone does not reveal them. Changing SETTINGS_SECRET means the secrets must be entered again.
 * Format: "v1:<iv>:<tag>:<ciphertext>" (base64url, AES-256-GCM).
 */
function key() {
  const s = process.env.SETTINGS_SECRET;
  if (!s || s.length < 32) {
    throw new AppError(500, "settings_secret_missing",
      "SETTINGS_SECRET is not set on the server (at least 32 characters). Add it to the environment, restart, then save the keys again.");
  }
  return createHash("sha256").update(s).digest();
}

export const hasSettingsSecret = () => (process.env.SETTINGS_SECRET?.length ?? 0) >= 32;

export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv, c.getAuthTag(), data].map(p => (typeof p === "string" ? p : p.toString("base64url"))).join(":");
}

export function decryptSecret(sealed: string) {
  const [v, iv, tag, data] = sealed.split(":");
  if (v !== "v1" || !iv || !tag || !data) throw new AppError(500, "secret_unreadable", "A saved key can't be read. Enter it again.");
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    throw new AppError(500, "secret_unreadable", "A saved key can't be read (SETTINGS_SECRET may have changed). Enter it again.");
  }
}

/**
 * Short-lived signed tokens (HMAC-SHA256, key derived from SETTINGS_SECRET), e.g. "an OTP was sent to this mobile"
 * and "this mobile was verified". `purpose` keeps one kind of token from being used as another. Returns null if
 * the token was changed, is for another purpose, or has expired.
 */
const hmacKey = (purpose: string) => createHash("sha256").update(`token:${purpose}:`).update(key()).digest();

export function signToken(purpose: string, payload: Record<string, unknown>, ttlSeconds: number) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlSeconds * 1000 })).toString("base64url");
  return `${body}.${createHmac("sha256", hmacKey(purpose)).update(body).digest("base64url")}`;
}

export function openToken<T extends Record<string, unknown>>(purpose: string, token: string | null | undefined): T | null {
  if (!token || token.length > 2000) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", hmacKey(purpose)).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp: number };
    return typeof data.exp === "number" && data.exp > Date.now() ? data : null;
  } catch { return null; }
}
