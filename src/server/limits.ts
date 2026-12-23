import "server-only";
import { log } from "./errors";

/**
 * The limits a customer can run into, each with its setting (environment variable) and default. Set them on v1, where
 * they are counted. A setting that is empty, not a whole number or out of range is ignored and the default is used, so a
 * typing mistake can neither lock customers out nor switch a limit off.
 */
const LIMITS = {
  /** OTP texts to one mobile number: at most MAX in MINUTES, and at most LONG_MAX in LONG_HOURS */
  OTP_MOBILE_MAX: [5, 1, 100],
  OTP_MOBILE_MINUTES: [10, 1, 60],
  OTP_MOBILE_LONG_MAX: [8, 1, 500],
  OTP_MOBILE_LONG_HOURS: [3, 1, 24],
  /** OTP texts asked for from one internet connection (people in one office share it) */
  OTP_VISITOR_MAX: [8, 1, 1000],
  OTP_VISITOR_MINUTES: [10, 1, 60],
  OTP_VISITOR_HOURLY_MAX: [15, 1, 5000],
  /** wrong codes typed for one mobile number; kept low, because it stops someone guessing a code */
  OTP_WRONG_MAX: [10, 3, 50],
  OTP_WRONG_HOURS: [3, 1, 24],
  /** OTP texts the whole shop sends in an hour: the ceiling on the SMS bill */
  OTP_SENDS_PER_HOUR: [120, 1, 100_000],
  /** orders started from one internet connection in 10 minutes */
  ORDERS_PER_VISITOR: [10, 1, 1000],
  /** sample kit and call-back requests: from one connection in 10 minutes, and for one mobile number in a day */
  LEADS_PER_VISITOR: [5, 1, 1000],
  LEADS_PER_MOBILE: [2, 1, 100],
} as const satisfies Record<string, readonly [normal: number, min: number, max: number]>;

const warned = new Set<string>();

/** The limit in force: the setting when it is valid, otherwise its default. */
export function limit(name: keyof typeof LIMITS): number {
  const [normal, min, max] = LIMITS[name];
  const raw = process.env[name]?.trim();
  if (!raw) return normal;
  const n = Number(raw);
  if (/^\d+$/.test(raw) && n >= min && n <= max) return n;
  if (!warned.has(name)) {
    warned.add(name);
    log("warn", `${name} must be a whole number from ${min} to ${max}; using ${normal}`);
  }
  return normal;
}
