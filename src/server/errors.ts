/** One error shape everywhere: { error: { code, message } }. Messages are safe to show; details stay in the logs. */
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const badRequest = (message = "Check the details and try again.", code = "bad_request") => new AppError(400, code, message);
export const unauthorized = (message = "Log in to continue.") => new AppError(401, "unauthorized", message);
export const forbidden = (message = "You don't have access to this.") => new AppError(403, "forbidden", message);
export const notFound = (message = "Not found.") => new AppError(404, "not_found", message);
export const conflict = (message: string) => new AppError(409, "conflict", message);
/** A limit was reached. `wait` says when to try again, in words ("8 minutes"). */
export class TooManyError extends AppError {
  constructor(public wait: string) { super(429, "rate_limited", `Too many attempts. Try again in ${wait}.`); }
}
export const tooMany = (seconds = 60) => new TooManyError(waitWords(seconds));

/** 45 → "1 minute", 500 → "9 minutes", 20000 → "6 hours": always rounded up, so waiting that long is enough. */
function waitWords(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const [n, unit] = minutes <= 90 ? [minutes, "minute"] : [Math.ceil(minutes / 60), "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** A failed database query names the values it was called with (mobiles, addresses, password hashes): those stay out of the logs. */
const withoutParams = (s: string) => (s.includes("Failed query:") ? s.replace(/\nparams:[\s\S]*?(?=(\n\s+at .*)*$)/, "\nparams: (hidden)") : s);

export function log(level: "info" | "warn" | "error", msg: string, extra: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...extra }, (_, v) => (typeof v === "string" ? withoutParams(v) : v));
  (level === "error" ? console.error : console.log)(line);
}
