import "server-only";

/**
 * Phone OTP through 2Factor (https://2factor.in). 2Factor makes, sends and checks the 6-digit code; we keep the
 * session id it answers with. `template` is the name of an approved template in 2Factor; empty uses its standard one.
 * The API key is part of the address, so the address must never reach a log or a message.
 */
const API = "https://2factor.in/API/V1";
type Config = { apiKey: string; template: string };

async function call(cfg: Config, ...path: string[]) {
  // 2Factor's own examples have a plain "+" before the country code
  const url = [API, ...[cfg.apiKey, "SMS", ...path].map(p => encodeURIComponent(p).replace("%2B", "+"))].join("/");
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  const text = await res.text();
  let json: { Status?: string; Details?: unknown } = {};
  try { json = JSON.parse(text) ?? {}; } catch { /* not JSON: reported below */ }
  const said = String(json.Details ?? text.slice(0, 200)).replaceAll(cfg.apiKey, "****");
  return { ok: res.ok && json.Status === "Success", said, httpStatus: res.status };
}

export async function sendTwofactor(cfg: Config, mobile: string) {
  const r = await call(cfg, `+91${mobile}`, "AUTOGEN", ...(cfg.template ? [cfg.template] : []));
  return { ok: r.ok && !!r.said, txId: r.ok ? r.said : null, message: r.ok ? "" : r.said, httpStatus: r.httpStatus };
}

/** The session id comes from our sealed ticket, which also holds the mobile it was sent to. */
export async function checkTwofactor(cfg: Config, sessionId: string, code: string) {
  const r = await call(cfg, "VERIFY", sessionId, code);
  // an expired code can also come back as "Success": only this answer means the code was right
  const ok = r.ok && r.said === "OTP Matched";
  // a refused key or a fault at 2Factor is not a wrong code
  if (!ok && !/^OTP (mismatch|expired)/i.test(r.said)) throw new Error(`2Factor: ${r.said} (HTTP ${r.httpStatus})`);
  return { ok, message: ok ? "" : r.said, httpStatus: r.httpStatus };
}
