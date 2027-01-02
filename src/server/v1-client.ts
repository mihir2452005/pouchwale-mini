import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { bridgeContext, bridged, bridgeUrl, sendSealed, type Visitor } from "./bridge";
import { ADMIN_COOKIE, adminDetour, blockedFor2fa, getAdmin } from "./auth";
import { hasDatabase } from "./db";
import { clientIpFrom } from "./client-ip";
import { CUSTOMER_COOKIE, CUSTOMER_COOKIE_OPTIONS } from "./customer";
import { log } from "./errors";
import { errorPayload, readBodyLimited } from "./http";

/**
 * The live website's side of the bridge (see bridge.ts): sends one shop action to v1, sealed, and returns its answer.
 * Only used when bridged() is true.
 */

/** The shop actions v1 serves over the bridge. */
export type BridgeAction =
  | "placeOrder" | "confirmPayment" | "trackOrder"
  | "requestOtp" | "verifyOtp"
  | "customerLogin" | "customerLogout" | "savedDetails" | "startExtraPayment" | "confirmExtraPayment" | "changeDeliveryAddress" | "accountView" | "downloadInvoice"
  | "getArtworkState" | "startArtworkUpload" | "finishArtworkUpload" | "getProofPage" | "approveDesign" | "askDesignChange"
  | "submitLead" | "confirmKitPayment" | "reportPayTrouble"
  | "lookupPincode"
  | "customerChat" | "sendChat"
  | "fullToday";

/** The visitor's details for v1: IP and browser for rate limits, and their customer-login cookie. */
async function visitor(): Promise<Visitor> {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  return {
    ip: clientIpFrom(h),
    userAgent: h.get("user-agent")?.slice(0, 300) || null,
    customer: jar.get(CUSTOMER_COOKIE)?.value?.slice(0, 2000) || null,
    visitorId: jar.get("pwm_vid")?.value?.slice(0, 64) || null,
  };
}

/** Sends one sealed message to v1 with the visitor's details, and opens its sealed answer (see sendSealed). */
async function exchange<T>(method: "POST" | "PUT", path: string, meta: Record<string, unknown>, tail: Buffer | undefined, timeoutMs: number) {
  return sendSealed<T>(bridgeUrl(), method, path, { ...meta, visitor: await visitor() }, tail, timeoutMs);
}

/**
 * Runs a shop action on v1. Throws when v1 can't be reached; the caller answers the visitor with its usual message.
 * `setCookie: false` for page renders, where cookies can't be changed (only Server Functions sign in or out).
 * `timeoutMs`: the whole call's budget, retries included; page renders pass less so a page never hangs for long.
 */
export async function viaV1<T>(action: BridgeAction, args: unknown[], { setCookie = true, timeoutMs = 75_000 } = {}): Promise<T> {
  // v1 on Render's free plan takes about a minute to wake from sleep; this also covers miniOrange and Razorpay calls
  const reply = await exchange<{ result: T; customer?: string }>("POST", "/api/v1/bridge", { call: { action, args } }, undefined, timeoutMs)
    .catch(err => { log("error", "bridge call failed", { action, err: String(err) }); throw err; });
  if (reply.status !== 200) {
    log("error", "bridge call failed", { action, httpStatus: reply.status });
    throw new Error(`v1 answered ${reply.status} to ${action}`);
  }
  const body = reply.body;
  if (setCookie && typeof body.customer === "string") {
    const jar = await cookies();
    if (body.customer) jar.set(CUSTOMER_COOKIE, body.customer, CUSTOMER_COOKIE_OPTIONS);
    else jar.delete(CUSTOMER_COOKIE);
  }
  return body.result;
}

/** Forwards one artwork piece (PUT /api/v1/artwork/:fileId/:part) to v1, sealed, with the visitor's details. */
export async function forwardArtworkPart(path: string, req: Request, maxBytes: number) {
  let body: Buffer;
  try { body = await readBodyLimited(req, maxBytes); } catch (err) {
    const { status, body: b } = errorPayload(err, "artwork", "/api/v1/artwork");
    return Response.json(b, { status });
  }
  const artwork = { order: req.headers.get("x-order") ?? "", pass: req.headers.get("x-artwork-pass") };
  try {
    const reply = await exchange("PUT", path, { artwork }, body, 60_000);
    return Response.json(reply.body, { status: reply.status, headers: { "cache-control": "no-store" } });
  } catch (err) {
    log("error", "bridge unavailable", { action: "artworkPart", err: String(err) });
    return Response.json({ error: { code: "unavailable", message: "Something went wrong. Try again in a moment." } }, { status: 503 });
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A shop action on the live website: runs `local`'s twin on v1 and returns its answer, typed like `local`.
 * When v1 can't be reached the visitor gets `fallback` (the action's usual "try again" answer).
 */
export async function fromV1<F extends (...args: any[]) => Promise<unknown>>(
  action: BridgeAction, args: Parameters<F>, _local: F, fallback: () => Promise<Awaited<ReturnType<F>>> | Awaited<ReturnType<F>>,
  opts: { timeoutMs?: number } = {},
): Promise<Awaited<ReturnType<F>>> {
  try {
    return await viaV1<Awaited<ReturnType<F>>>(action, args, opts);
  } catch (err) {
    log("error", "bridge unavailable", { action, err: String(err) });
    return fallback();
  }
}

/**
 * v1 on the internet is not a second public shop (see src/proxy.ts): its shop actions run only for calls that came
 * through the sealed bridge, or for a signed-in admin trying the shop there. The proxy's redirect only looks for an
 * admin cookie's name; this is the check that counts.
 */
export async function shopClosedHere() {
  if (process.env.NODE_ENV !== "production" || !hasDatabase() || process.env.V1_PUBLIC_SHOP === "true") return false;
  // a missing LIVE_SITE_URL no longer opens v1 as a second public shop: that takes V1_PUBLIC_SHOP=true on purpose
  if (bridgeContext()) return false;
  const admin = await getAdmin();
  return !admin || blockedFor2fa(admin);
}

/**
 * After shopClosedHere() refused: an admin whose login ended (or is unfinished) while the page was open goes to the
 * login page, not to a "something went wrong". Returns for everyone else. Call it outside try/catch: redirect() throws.
 */
export async function sendAdminToLogin() {
  const detour = (await cookies()).has(ADMIN_COOKIE) ? adminDetour(await getAdmin()) : null;
  if (detour) redirect(detour);
}

/**
 * A shop action: on the live website it runs on v1 over the bridge; on v1 it runs here, unless v1's shop is closed
 * to this caller. Either way a failure gets `fallback`, the action's usual "try again" answer.
 */
export async function shopAction<F extends (...args: any[]) => Promise<unknown>>(
  action: BridgeAction, args: Parameters<F>, local: F, fallback: () => Promise<Awaited<ReturnType<F>>> | Awaited<ReturnType<F>>,
): Promise<Awaited<ReturnType<F>>> {
  if (bridged()) return fromV1(action, args, local, fallback);
  if (await shopClosedHere()) {
    log("warn", "shop action refused on v1: not from the live website", { action });
    await sendAdminToLogin();
    return fallback();
  }
  return local(...args) as Promise<Awaited<ReturnType<F>>>;
}
