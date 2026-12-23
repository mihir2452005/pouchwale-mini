import "server-only";
import { checkOtp, getOtpConfig, sendOtp } from "./integrations";
import { openToken, signToken } from "./secrets";
import { rateLimit } from "./rate-limit";
import { sha256 } from "./crypto";
import { log } from "./errors";
import { ShopError, type MessageKey } from "./messages";

/**
 * Mobile number checks for the shop (checkout and the free sample kit form).
 *
 * Live (Admin → Payments & OTP switched on): MSG91, Fast2SMS or miniOrange sends a real SMS. The browser gets a signed "ticket"
 * (mobile + OTP transaction, 10 minutes), and after the right code a signed "proof" (mobile, 2 hours).
 * Orders and kit requests are only accepted with a proof for the same mobile.
 *
 * Demo (switched off): no SMS, any 6 digits pass, and orders and requests are accepted as before.
 */

const TICKET = "otp-ticket", PROOF = "otp-proof";
const DEMO = "demo";
/** Real SMS the whole shop may send in an hour (OTP_SENDS_PER_HOUR; default 120). */
const OTP_SENDS_PER_HOUR = Number(process.env.OTP_SENDS_PER_HOUR) || 120;

/** An OTP problem for the visitor; the wording is in Admin → Website content → Error messages. */
export class OtpError extends ShopError {
  constructor(key: MessageKey) { super(key); }
}

export async function startPhoneCheck(mobile: string, ip: string) {
  await rateLimit(`otp-send:ip:${ip}`, 8, 600);
  // and per hour: a few visitors alone can't use up the shop-wide SMS ceiling (IPv6 is counted per /64)
  await rateLimit(`otp-send:ip-hour:${ip}`, 15, 3600);
  await rateLimit(`otp-send:mobile:${sha256(mobile)}`, 4, 600);
  // a day's ceiling per number: one phone can't be flooded, and codes for it can't be fished for all day
  await rateLimit(`otp-send:mobile-day:${sha256(mobile)}`, 10, 86400);
  const cfg = await getOtpConfig();
  if (!cfg) {
    // on the internet, OTP switched off is a misconfiguration: refuse rather than let any 6 digits through
    if (!demoOrdersAllowed()) { log("error", "OTP is switched off on the live shop; phone checks refused (switch it on, or set ALLOW_DEMO_ORDERS=true)"); throw new OtpError("otpSendFailed"); }
    return { ticket: DEMO, demo: true };
  }
  // a ceiling on real SMS for the whole shop, so a bot cycling through numbers can't run up the SMS bill
  await rateLimit("otp-send:all", OTP_SENDS_PER_HOUR, 3600).catch(err => {
    log("error", "OTP: the shop-wide hourly SMS limit was reached", { limit: OTP_SENDS_PER_HOUR });
    throw err;
  });
  const r = await sendOtp(cfg, mobile).catch(err => { log("error", "OTP send failed", { provider: cfg.name, err: String(err) }); return null; });
  if (!r?.ok || !r.txId) {
    if (r) log("warn", "OTP provider refused to send", { provider: cfg.name, httpStatus: r.httpStatus, message: r.message });
    throw new OtpError("otpSendFailed");
  }
  return { ticket: signToken(TICKET, { m: mobile, tx: r.txId }, 600), demo: false };
}

export async function finishPhoneCheck(ticket: string, code: string) {
  const cfg = await getOtpConfig();
  if (ticket === DEMO) {
    // a demo ticket only works while OTP is switched off
    if (cfg || !demoOrdersAllowed()) throw new OtpError("otpSendAgain");
    if (!/^\d{6}$/.test(code)) throw new OtpError("otpSixDigits");
    return { proof: DEMO };
  }
  const t = openToken<{ m: string; tx: string }>(TICKET, ticket);
  if (!t || !cfg) throw new OtpError("otpExpired");
  await rateLimit(`otp-check:${sha256(t.tx)}`, 5, 600);
  // wrong guesses are also counted per number, across every code sent to it, so asking for new codes doesn't reset them
  const who = sha256(t.m);
  await rateLimit(`otp-check:mobile:${who}`, 10, 3600);
  await rateLimit(`otp-check:mobile-day:${who}`, 20, 86400);
  const r = await checkOtp(cfg, t.tx, code).catch(err => { log("error", "OTP check failed", { provider: cfg.name, err: String(err) }); return null; });
  if (!r) throw new OtpError("otpCheckFailed");
  if (!r.ok) throw new OtpError("otpWrong");
  return { proof: signToken(PROOF, { m: t.m }, 2 * 3600) };
}

/** True when this mobile may place an order or request a kit: a valid proof for it, or OTP is switched off (demo). */
/**
 * True only when the mobile was really checked by SMS: OTP switched on and a valid proof for this number. A demo
 * phone check (no SMS keys, ALLOW_DEMO_ORDERS) is not, so the number may belong to someone else.
 */
export async function isPhoneProven(mobile: string, proof: string | null | undefined) {
  return Boolean(await getOtpConfig()) && openToken<{ m: string }>(PROOF, proof)?.m === mobile;
}

/**
 * Limits for orders whose mobile was not checked (demo orders): per IP, per mobile and for the whole shop, so a bot
 * can't fill the order list with strangers' numbers. DEMO_ORDERS_PER_DAY sets the shop-wide ceiling (default 30).
 */
export async function limitUncheckedOrder(ip: string, mobile: string) {
  await rateLimit(`demo-order:ip:${ip}`, 3, 3600);
  await rateLimit(`demo-order:mobile:${sha256(mobile)}`, 2, 86400);
  await rateLimit("demo-order:all", Math.max(1, Number(process.env.DEMO_ORDERS_PER_DAY) || 30), 86400);
}

export async function isPhoneVerified(mobile: string, proof: string | null | undefined) {
  const cfg = await getOtpConfig();
  if (!cfg) return demoOrdersAllowed();
  return openToken<{ m: string }>(PROOF, proof)?.m === mobile;
}

/**
 * Customer login ("Your orders"): only a real OTP proves the number. While OTP is switched off (demo, any 6 digits
 * pass) login is refused on the internet, because anyone could type any number; on a developer's computer, or with
 * ALLOW_DEMO_LOGIN=1, the demo still signs in so the page can be tried.
 */
export async function mobileFromLoginProof(mobile: string, proof: string | null | undefined) {
  const cfg = await getOtpConfig();
  if (cfg) return openToken<{ m: string }>(PROOF, proof)?.m === mobile ? mobile : null;
  return proof === DEMO && demoLoginAllowed() ? mobile : null;
}

/**
 * Demo checkout (any 6 digits pass the phone check, orders saved unpaid) is for a developer's computer only.
 * On the internet it is refused, so a bot can't fill the order list while OTP or payments are switched off.
 * ALLOW_DEMO_ORDERS=true turns it back on for a test copy.
 */
export const demoOrdersAllowed = () => process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_ORDERS === "true";

export const demoLoginAllowed = () => process.env.NODE_ENV !== "production" || process.env.ALLOW_DEMO_LOGIN === "1";
