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
export const tooMany = (message = "Too many attempts. Wait a minute and try again.") => new AppError(429, "rate_limited", message);

export function log(level: "info" | "warn" | "error", msg: string, extra: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, msg, time: new Date().toISOString(), ...extra });
  (level === "error" ? console.error : console.log)(line);
}
