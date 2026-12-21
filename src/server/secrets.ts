import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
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
      "SETTINGS_SECRET is not set on the site (at least 32 characters). Add it to the environment, restart, then save the keys again.");
  }
  return createHash("sha256").update(s).digest();
}

/** For a value kept encrypted that may still be plain from before (it is sealed again at the next save). */
export function openStored(v: string | null | undefined) {
  if (!v) return "";
  if (!v.startsWith("v1:")) return v;
  try { return decryptSecret(v); } catch { return ""; }
}

/** A value saved before it was kept encrypted: still plain, so it should be sealed now. */
export const isPlainStored = (v: string | null | undefined) => Boolean(v) && !v!.startsWith("v1:") && hasSettingsSecret();

/** Encrypts a value for storage; an empty one stays empty. */
export const sealStored = (plain: string) => (plain ? encryptSecret(plain) : "");

/** "••••abcd" for audit logs and screens: enough to tell which value it is, never the value. */
export const lastFour = (plain: string) => (plain ? `••••${plain.slice(-4)}` : "");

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
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"), { authTagLength: 16 });
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
  } catch {
    throw new AppError(500, "secret_unreadable", "A saved key can't be read (SETTINGS_SECRET may have changed). Enter it again.");
  }
}

/**
 * Short-lived sealed tokens, e.g. "an OTP was sent to this mobile", "this mobile was verified" and the customer's
 * login cookie. Sealed with AES-256-GCM (key derived from SETTINGS_SECRET and the purpose), so the browser can
 * neither read what's inside (mobile number, OTP transaction) nor change it. `purpose` keeps one kind of token from
 * being used as another. Returns null if the token was changed, is for another purpose, or has expired.
 * Format: "t2.<iv>.<ciphertext>.<tag>" (base64url).
 */
const tokenKey = (purpose: string) => createHash("sha256").update(`token:${purpose}:`).update(key()).digest();

export function signToken(purpose: string, payload: Record<string, unknown>, ttlSeconds: number) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", tokenKey(purpose), iv);
  c.setAAD(Buffer.from(purpose));
  const data = Buffer.concat([c.update(JSON.stringify({ ...payload, exp: Date.now() + ttlSeconds * 1000 }), "utf8"), c.final()]);
  return ["t2", iv.toString("base64url"), data.toString("base64url"), c.getAuthTag().toString("base64url")].join(".");
}

export function openToken<T extends Record<string, unknown>>(purpose: string, token: string | null | undefined): T | null {
  if (!token || token.length > 2000) return null;
  const [v, iv, data, tag] = token.split(".");
  if (v !== "t2" || !iv || !data || !tag) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", tokenKey(purpose), Buffer.from(iv, "base64url"), { authTagLength: 16 });
    d.setAAD(Buffer.from(purpose));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    const plain = Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
    const out = JSON.parse(plain) as T & { exp: number };
    return typeof out.exp === "number" && out.exp > Date.now() ? out : null;
  } catch { return null; }
}
