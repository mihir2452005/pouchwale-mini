import "server-only";
import { checkOtp, getOtpConfig, sendOtp } from "./integrations";
import { openToken, signToken } from "./secrets";
import { rateLimit } from "./rate-limit";
import { sha256 } from "./crypto";
import { AppError, log } from "./errors";

/**
 * Mobile number checks for the shop (checkout and the free sample kit form).
 *
 * Live (Admin → Payments & OTP switched on): miniOrange sends a real SMS. The browser gets a signed "ticket"
 * (mobile + miniOrange transaction, 10 minutes), and after the right code a signed "proof" (mobile, 2 hours).
 * Orders and kit requests are only accepted with a proof for the same mobile.
 *
 * Demo (switched off): no SMS, any 6 digits pass, and orders and requests are accepted as before.
 */

const TICKET = "otp-ticket", PROOF = "otp-proof";
const DEMO = "demo";

export class OtpError extends AppError {
  constructor(message: string) { super(400, "otp", message); }
}

export async function startPhoneCheck(mobile: string, ip: string) {
  await rateLimit(`otp-send:ip:${ip}`, 8, 600);
  await rateLimit(`otp-send:mobile:${sha256(mobile)}`, 4, 600);
  const cfg = await getOtpConfig();
  if (!cfg) return { ticket: DEMO, demo: true };
  const r = await sendOtp(cfg, mobile).catch(err => { log("error", "miniOrange send failed", { err: String(err) }); return null; });
  if (!r?.ok || !r.txId) {
    if (r) log("warn", "miniOrange refused to send", { httpStatus: r.httpStatus, message: r.message });
    throw new OtpError("We couldn't send the OTP just now. Check the number and try again in a minute.");
  }
  return { ticket: signToken(TICKET, { m: mobile, tx: r.txId }, 600), demo: false };
}

export async function finishPhoneCheck(ticket: string, code: string) {
  const cfg = await getOtpConfig();
  if (ticket === DEMO) {
    // a demo ticket only works while OTP is switched off
    if (cfg) throw new OtpError("Please send the OTP again.");
    if (!/^\d{6}$/.test(code)) throw new OtpError("Enter the 6-digit OTP.");
    return { proof: DEMO };
  }
  const t = openToken<{ m: string; tx: string }>(TICKET, ticket);
  if (!t || !cfg) throw new OtpError("This OTP has expired. Send a new one.");
  await rateLimit(`otp-check:${t.tx}`, 5, 600);
  const r = await checkOtp(cfg, t.tx, code).catch(err => { log("error", "miniOrange validate failed", { err: String(err) }); return null; });
  if (!r) throw new OtpError("We couldn't check the OTP just now. Try again in a minute.");
  if (!r.ok) throw new OtpError("That OTP isn't right. Check the SMS and try again.");
  return { proof: signToken(PROOF, { m: t.m }, 2 * 3600) };
}

/** True when this mobile may place an order or request a kit: a valid proof for it, or OTP is switched off (demo). */
export async function isPhoneVerified(mobile: string, proof: string | null | undefined) {
  const cfg = await getOtpConfig();
  if (!cfg) return true;
  return openToken<{ m: string }>(PROOF, proof)?.m === mobile;
}
