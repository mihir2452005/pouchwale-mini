import "server-only";
import { randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { PATH, options, stateOf, type LoginUser as User } from "./admin-device";
import { randomToken, sha256 } from "./crypto";
import { log } from "./errors";
import { getEmailConfig, sendEmail } from "./integrations";
import { rateLimit } from "./rate-limit";
import { hasSettingsSecret, openToken, signToken } from "./secrets";
import { teamLook } from "./team-mail";

/** The code emailed to an admin who logs in with a new browser, and the email that tells them it happened. */
const CODE_MINUTES = 10, CODE_COOKIE = "pwm_login_code";

/** ADMIN_NEW_DEVICE_CODE=false: no emailed code for a new browser (only if the shop's email stops working and someone is stuck). */
const codeSwitchedOff = () => process.env.ADMIN_NEW_DEVICE_CODE?.trim().toLowerCase() === "false";

const fmtTime = (d: Date) => `${d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} (India time)`;
type Where = { ip: string; userAgent: string | null };
const whereFrom = (w: Where) => `When: ${fmtTime(new Date())}\nInternet address: ${w.ip}\nBrowser: ${w.userAgent ?? "not known"}`;

/**
 * Emails a code for a login from a new browser. "off" = no code is possible or wanted here (the shop has no email set
 * up, or it is switched off): the password alone is enough, as before.
 */
export async function sendLoginCode(user: User, where: Where): Promise<"sent" | "off" | "failed"> {
  if (codeSwitchedOff() || !hasSettingsSecret()) return "off";
  const cfg = await getEmailConfig();
  if (!cfg) return "off";
  await rateLimit(`login-code:${user.id}:${where.ip}`, 4, 600);
  await rateLimit(`login-code:${user.id}`, 20, 3600);
  const code = String(randomInt(100_000_000)).padStart(8, "0");
  const sent = await sendEmail(cfg, await teamLook({
    to: [user.email],
    subject: "Your Pouchwale Mini admin login code",
    text: `Hi ${user.name},\n\nYour login code is ${code.slice(0, 4)} ${code.slice(4)}. It works for ${CODE_MINUTES} minutes, only in the browser that asked for it.\n\n${whereFrom(where)}\n\nNever give this code to anyone, also not to someone who says they are from Pouchwale, Render or Google.\n\nNot you? Then someone knows your password. Don't share the code, and change your password (or ask a superadmin to reset it) now.`,
  }, "login"));
  if (!sent.ok) { log("error", "admin login code not sent", { httpStatus: sent.httpStatus, message: sent.message }); return "failed"; }
  (await cookies()).set(CODE_COOKIE, signToken("admin-login-code", { a: user.id, s: stateOf(user), c: code, j: randomToken() }, CODE_MINUTES * 60), options(CODE_MINUTES * 60));
  return "sent";
}

/** Checks the emailed code: "none" = this browser has no code waiting (it ran out, or was never asked for). At most 5 tries for one code, and it works once. */
export async function checkLoginCode(user: User, typed: string): Promise<"right" | "wrong" | "none"> {
  const jar = await cookies();
  const t = openToken<{ a: string; s: string; c: string; j: string }>("admin-login-code", jar.get(CODE_COOKIE)?.value);
  if (!t || t.a !== user.id || t.s !== stateOf(user)) return "none";
  const ok = await rateLimit(`login-code-try:${t.j}`, 5, 86400).then(() => true, () => false);
  if (!ok) { jar.delete({ name: CODE_COOKIE, path: PATH }); return "none"; }
  if (sha256(typed.replace(/\s/g, "")) !== sha256(t.c)) return "wrong";
  jar.delete({ name: CODE_COOKIE, path: PATH });
  return await rateLimit(`login-code-used:${t.j}`, 1, 86400).then(() => "right" as const, () => "none" as const);
}

/** Tells an admin that their login was used in a new browser. Never throws. */
export async function tellNewBrowser(user: User, where: Where) {
  try {
    const cfg = await getEmailConfig();
    if (!cfg) return;
    const sent = await sendEmail(cfg, await teamLook({
      to: [user.email],
      subject: "New login to Pouchwale Mini admin",
      text: `Hi ${user.name},\n\nSomeone logged in to the admin panel as you, in a browser you have not used before.\n\n${whereFrom(where)}\n\nIf it was you, there is nothing to do.\n\nNot you? Ask a superadmin to reset your password now: that logs out every browser.`,
    }, "login"));
    if (!sent.ok) log("warn", "new login email not sent", { httpStatus: sent.httpStatus, message: sent.message });
  } catch (err) { log("warn", "new login email not sent", { err: String(err) }); }
}
