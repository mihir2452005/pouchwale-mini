import "server-only";
import { createHash, randomInt } from "node:crypto";
import { openToken, signToken } from "./secrets";

/**
 * Phone OTP through Fast2SMS (https://docs.fast2sms.com). Fast2SMS only delivers the SMS: we make the 6-digit code,
 * and its hash travels in the sealed (encrypted) transaction the browser holds, so nothing but us can read or check it.
 *  - quick: Quick SMS route, needs only the API key
 *  - otp:   OTP API, needs an OTP Template ID (and Fast2SMS's website verification)
 *  - dlt:   DLT route, needs the approved Sender ID and Message ID
 */
export const FAST2SMS_METHODS = ["quick", "otp", "dlt"] as const;
export type Fast2smsMethod = (typeof FAST2SMS_METHODS)[number];
export type Fast2smsSettings = { method: Fast2smsMethod; otpId: string; senderId: string; messageId: string; variables: string };

const API = "https://www.fast2sms.com/dev";
const PURPOSE = "fast2sms-otp";
const MINUTES = 10;
const hash = (mobile: string, code: string) => createHash("sha256").update(`${mobile}:${code}`).digest("base64url");

/** What is still missing before this method can send, for the admin; null when it is complete. */
export function fast2smsMissing(s: Fast2smsSettings) {
  if (s.method === "otp" && !s.otpId) return "Add the Fast2SMS OTP Template ID, or choose Quick SMS.";
  if (s.method === "dlt" && (!s.senderId || !s.messageId)) return "Add the DLT Sender ID and Message ID, or choose Quick SMS.";
  return null;
}

export async function sendFast2sms(cfg: { apiKey: string } & Fast2smsSettings, mobile: string) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const variables = (cfg.variables || "{otp}").replaceAll("{otp}", code);
  const [path, body] = cfg.method === "otp"
    ? ["otp/send", { mobile, otp_id: cfg.otpId, otp: code, otp_expiry: MINUTES, ...(cfg.variables && { variables_values: cfg.variables }) }]
    : cfg.method === "dlt"
      ? ["bulkV2", { route: "dlt", sender_id: cfg.senderId, message: cfg.messageId, variables_values: variables, numbers: mobile }]
      : ["bulkV2", { route: "q", message: `${code} is your OTP for Pouchwale Mini. It is valid for ${MINUTES} minutes. Do not share it with anyone.`, numbers: mobile }];
  const res = await fetch(`${API}/${path}`, {
    method: "POST", headers: { Authorization: cfg.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10_000), cache: "no-store",
  });
  const text = await res.text();
  let json: { return?: boolean | string; status_code?: number; message?: string | string[] } = {};
  try { json = JSON.parse(text); } catch { /* not JSON: reported below */ }
  const ok = res.ok && String(json.return) === "true";
  // never repeat the code in a message or a log, should Fast2SMS echo what we sent
  const said = [json.message ?? text.slice(0, 200)].flat().join(" ").replaceAll(code, "******");
  return {
    ok, httpStatus: res.status, message: json.status_code && !ok ? `${said} (code ${json.status_code})` : said,
    txId: ok ? signToken(PURPOSE, { m: mobile, h: hash(mobile, code) }, MINUTES * 60) : null,
  };
}

/** Guesses are limited by the caller (otp.ts), per transaction and per number. */
export function checkFast2sms(txId: string, code: string) {
  const t = openToken<{ m: string; h: string }>(PURPOSE, txId);
  return { ok: !!t && t.h === hash(t.m, code), message: t ? "wrong code" : "expired", httpStatus: 200 };
}
