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
  /** orders started from one internet connection, in MINUTES */
  ORDERS_PER_VISITOR: [10, 1, 1000],
  ORDERS_VISITOR_MINUTES: [10, 1, 60],
  /** sample kit and call-back requests: from one connection in MINUTES, for one mobile number in HOURS, and for the whole shop in a day (each kind) */
  LEADS_PER_VISITOR: [5, 1, 1000],
  LEADS_VISITOR_MINUTES: [10, 1, 60],
  LEADS_PER_MOBILE: [2, 1, 100],
  LEADS_MOBILE_HOURS: [24, 1, 24],
  LEADS_PER_DAY: [100, 1, 100_000],
  /** from one internet connection in 10 minutes: tries at paying a kit's shipping or an extra payment, payments checked, sign-ins to Your orders, saved details looked up, orders tracked */
  PAY_PER_VISITOR: [20, 5, 1000],
  LOGIN_PER_VISITOR: [20, 1, 1000],
  SAVED_DETAILS_PER_VISITOR: [30, 1, 1000],
  TRACK_PER_VISITOR: [60, 1, 1000],
  /** artwork uploads started from one internet connection in an hour */
  ARTWORK_PER_VISITOR: [30, 1, 1000],
  /** delivery address changes by one mobile number in an hour */
  ADDRESS_PER_MOBILE: [10, 1, 100],
  /** chat messages to the designer from one mobile number in 10 minutes */
  CHAT_PER_MOBILE: [30, 1, 1000],
  /** orders whose mobile was not checked by a real OTP: from one connection in an hour, for one mobile and for the whole shop in a day */
  DEMO_ORDERS_PER_VISITOR: [3, 1, 1000],
  DEMO_ORDERS_PER_MOBILE: [2, 1, 1000],
  DEMO_ORDERS_PER_DAY: [30, 1, 100_000],
  /** flood protection, on each site by itself: pages and data calls from one internet connection in a minute, and how many milliseconds behind the server may be before it lets fewer new visits in */
  PAGES_PER_VISITOR: [300, 60, 100_000],
  BUSY_AFTER_MS: [150, 50, 60_000],
} as const satisfies Record<string, readonly [normal: number, min: number, max: number]>;

const warned = new Set<string>();

/** The limit in force: the setting when it is valid, otherwise its default (or `instead`, where another default applies). */
export function limit(name: keyof typeof LIMITS, instead?: number): number {
  const [usual, min, max] = LIMITS[name], normal = instead ?? usual;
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
