import "server-only";

/**
 * Phone OTP through an MSG91 OTP Widget (https://docs.msg91.com/otp-widget). MSG91 makes, sends and checks the code;
 * we call its server API, so the shop keeps its own OTP boxes and the Auth Key never reaches the browser.
 * The code's length, wording and expiry are set in the widget. Replies are 200 even for errors: only `type` tells.
 */
const API = "https://api.msg91.com/api/v5/widget";
type Config = { widgetId: string; authKey: string };

async function call(path: "sendOtp" | "verifyOtp", cfg: Config, body: object) {
  const res = await fetch(`${API}/${path}`, {
    method: "POST", headers: { authkey: cfg.authKey, "Content-Type": "application/json" },
    body: JSON.stringify({ widgetId: cfg.widgetId, ...body }), signal: AbortSignal.timeout(10_000), cache: "no-store",
  });
  const text = await res.text();
  let json: { type?: string; message?: unknown; error?: unknown; code?: string | number; invisibleVerified?: boolean } = {};
  try { json = JSON.parse(text) ?? {}; } catch { /* not JSON: reported below */ }
  const ok = res.ok && json.type === "success";
  const said = String(json.message ?? json.error ?? text.slice(0, 200));
  return { ok, json, httpStatus: res.status, said, message: ok ? "" : json.code ? `${said} (code ${json.code})` : said };
}

export async function sendMsg91(cfg: Config, mobile: string) {
  const r = await call("sendOtp", cfg, { identifier: `91${mobile}` });
  // "invisible" verification answers with an access token instead of a request id: no code was sent, so nothing to check
  if (r.ok && (r.json.invisibleVerified || r.said.split(".").length === 3)) {
    return { ok: false, httpStatus: r.httpStatus, txId: null, message: "The widget used Invisible OTP, so no SMS was sent. Turn Invisible OTP off in the MSG91 widget." };
  }
  return { ok: r.ok && !!r.said, httpStatus: r.httpStatus, txId: r.ok ? r.said : null, message: r.message };
}

/** The request id comes from our sealed ticket, which also holds the mobile it was sent to. */
export async function checkMsg91(cfg: Config, reqId: string, code: string) {
  const r = await call("verifyOtp", cfg, { reqId, otp: code });
  // a refused key or a fault at MSG91 is not a wrong code
  if (!r.ok && (r.httpStatus >= 500 || ["201", "418"].includes(String(r.json.code)))) throw new Error(`MSG91: ${r.message}`);
  return { ok: r.ok, message: r.message, httpStatus: r.httpStatus };
}
