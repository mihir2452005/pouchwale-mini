import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, timingSafeEqual } from "node:crypto";
import { hasDatabase } from "./db";

/**
 * The bridge between the live website (no database) and the v1 backend (the database, Razorpay and miniOrange keys).
 *
 * On the live website every shop action that needs the backend (OTP, order, payment, tracking, Your orders, artwork,
 * sample kit) is sent server-to-server to v1's POST /api/v1/bridge, signed with LIVE_REFRESH_SECRET (set on both).
 * The visitor's IP, browser and customer-login token travel along in headers, so v1 applies the same rate limits and
 * shows only that customer's own orders. The customer token is sealed by v1; the live website only stores it as the
 * visitor's httpOnly cookie and cannot read it.
 *
 * On v1, a bridged call runs inside a context (below): clientInfo() and the customer session read from it instead of
 * the request's own headers and cookies.
 */

export type BridgeContext = {
  ip: string;
  userAgent: string | null;
  /** the customer-login token the live website holds for this visitor ("" or null = not signed in) */
  customer: string | null;
  /** set when the action signed the customer in (a new token) or out ("") */
  setCustomer?: string;
};

const store = new AsyncLocalStorage<BridgeContext>();

/** The bridged call being served on v1, if any. */
export const bridgeContext = () => store.getStore();

export const BRIDGE_KEY_HEADER = "x-bridge-key";

const sourceUrl = () => process.env.LIVE_SOURCE_URL?.trim().replace(/\/+$/, "") || null;
const bridgeSecret = () => process.env.LIVE_REFRESH_SECRET?.trim() || null;

/** True on the live website: no database here, so shop actions go to v1. */
export const bridged = () => !hasDatabase() && !!sourceUrl() && !!bridgeSecret();

export const bridgeTarget = () => ({ url: sourceUrl()!, secret: bridgeSecret()! });

/** v1: does this request carry the shared bridge secret? (constant-time compare) */
export function bridgeAuthOk(h: Headers) {
  const secret = bridgeSecret(), got = h.get(BRIDGE_KEY_HEADER);
  if (!secret || !got || !hasDatabase()) return false;
  const a = createHash("sha256").update(secret).digest(), b = createHash("sha256").update(got).digest();
  return timingSafeEqual(a, b);
}

/** v1: runs a bridged call with the visitor's details from the live website. */
export function runBridged<T>(h: Headers, fn: (ctx: BridgeContext) => Promise<T>) {
  const ctx: BridgeContext = {
    ip: (h.get("x-bridge-ip") || "unknown").slice(0, 100),
    userAgent: h.get("x-bridge-ua")?.slice(0, 300) || null,
    customer: h.get("x-bridge-customer")?.slice(0, 2000) || null,
  };
  return store.run(ctx, () => fn(ctx));
}
