import "server-only";
import { cookies, headers } from "next/headers";
import { BRIDGE_KEY_HEADER, bridgeTarget } from "./bridge";
import { clientIpFrom } from "./client-ip";
import { CUSTOMER_COOKIE, CUSTOMER_COOKIE_OPTIONS } from "./customer";
import { log } from "./errors";

/**
 * The live website's side of the bridge (see bridge.ts): sends one shop action to v1 and returns its answer.
 * Only used when bridged() is true.
 */

/** The shop actions v1 serves over the bridge. */
export type BridgeAction =
  | "placeOrder" | "confirmPayment" | "trackOrder"
  | "requestOtp" | "verifyOtp"
  | "customerLogin" | "startExtraPayment" | "confirmExtraPayment" | "accountView"
  | "getArtworkState" | "startArtworkUpload" | "finishArtworkUpload"
  | "submitLead"
  | "lookupPincode";

/** The visitor's details for v1: IP and browser for rate limits, and their customer-login cookie. */
async function visitorHeaders() {
  const [h, jar] = await Promise.all([headers(), cookies()]);
  const { secret } = bridgeTarget();
  return {
    [BRIDGE_KEY_HEADER]: secret,
    "x-bridge-ip": clientIpFrom(h),
    "x-bridge-ua": h.get("user-agent")?.slice(0, 300) ?? "",
    "x-bridge-customer": jar.get(CUSTOMER_COOKIE)?.value ?? "",
  };
}

/**
 * Runs a shop action on v1. Throws when v1 can't be reached; the caller answers the visitor with its usual message.
 * `setCookie: false` for page renders, where cookies can't be changed (only Server Functions sign in or out).
 */
export async function viaV1<T>(action: BridgeAction, args: unknown[], { setCookie = true } = {}): Promise<T> {
  const { url } = bridgeTarget();
  const send = async () => fetch(`${url}/api/v1/bridge`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(await visitorHeaders()) },
    body: JSON.stringify({ action, args }),
    cache: "no-store",
    // v1 on Render's free plan takes about a minute to wake from sleep; this also covers miniOrange and Razorpay calls
    signal: AbortSignal.timeout(75_000),
  });
  let res = await send();
  // 502/503: Render's front door could not reach v1 (still waking, or restarting), so the action never ran: one more try
  if (res.status === 502 || res.status === 503) {
    await new Promise(r => setTimeout(r, 4_000));
    res = await send();
  }
  if (!res.ok) {
    log("error", "bridge call failed", { action, httpStatus: res.status });
    throw new Error(`v1 answered ${res.status} to ${action}`);
  }
  const body = await res.json() as { result: T; customer?: string };
  if (setCookie && typeof body.customer === "string") {
    const jar = await cookies();
    if (body.customer) jar.set(CUSTOMER_COOKIE, body.customer, CUSTOMER_COOKIE_OPTIONS);
    else jar.delete(CUSTOMER_COOKIE);
  }
  return body.result;
}

/** Forwards one artwork piece (PUT /api/v1/artwork/:fileId/:part) to v1 with the visitor's details. */
export async function forwardArtworkPart(path: string, req: Request, maxBytes: number) {
  const { url } = bridgeTarget();
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length > maxBytes) return Response.json({ error: { code: "bad_request", message: "Each piece is at most 4 MB." } }, { status: 400 });
  const pass: Record<string, string> = {};
  for (const k of ["x-order", "x-artwork-pass", "content-type"]) {
    const v = req.headers.get(k);
    if (v) pass[k] = v;
  }
  const res = await fetch(`${url}${path}`, {
    method: "PUT",
    headers: { ...pass, ...(await visitorHeaders()) },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
  return new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: { "content-type": res.headers.get("content-type") ?? "application/json", "cache-control": "no-store" },
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A shop action on the live website: runs `local`'s twin on v1 and returns its answer, typed like `local`.
 * When v1 can't be reached the visitor gets `fallback` (the action's usual "try again" answer).
 */
export async function fromV1<F extends (...args: any[]) => Promise<unknown>>(
  action: BridgeAction, args: Parameters<F>, _local: F, fallback: () => Promise<Awaited<ReturnType<F>>> | Awaited<ReturnType<F>>,
): Promise<Awaited<ReturnType<F>>> {
  try {
    return await viaV1<Awaited<ReturnType<F>>>(action, args);
  } catch (err) {
    log("error", "bridge unavailable", { action, err: String(err) });
    return fallback();
  }
}
