import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, hasDatabase } from "./db";

/**
 * The bridge between the live website (no database) and the v1 backend (the database, Razorpay and miniOrange keys).
 *
 * On the live website every shop action that needs the backend (OTP, order, payment, tracking, Your orders, artwork,
 * sample kit, pincode) is sent server-to-server to v1. The visitor's IP, browser and customer-login token go along,
 * so v1 applies the same rate limits and shows only that customer's own orders. On v1 a bridged call runs inside a
 * context (below): clientInfo() and the customer session read from it instead of the request's own headers.
 *
 * "Send to live website" uses the same seal (see live.ts): v1's "reload now" message to the live website, and the
 * words, logo and prices the live website then asks v1 for.
 *
 * Protocol "pwm-bridge/2" — every message, both ways, is sealed; the secret itself never travels:
 *  - BRIDGE_SECRET: 256+ random bits (base64url), set on both services, used for nothing else.
 *  - Per message, a fresh key: HKDF-SHA-512(secret, salt = the message's 256-bit random nonce, info = direction).
 *    So no two messages share a key, and the request and the reply use different keys.
 *  - AES-256-GCM encrypts and authenticates the body (the action, its arguments, the visitor's details). The
 *    additional data binds the method, path, key id, timestamp and nonce: change any byte and it fails to open.
 *  - The timestamp must be within 60 s of the receiver's clock, and every accepted nonce is remembered (v1: in
 *    Postgres, for a day; the live website: in memory), so a captured message can't be sent again.
 *  - The reply is sealed with the reply key of the same nonce: the live website accepts only the answer to its own
 *    request, from a server that holds the secret.
 *  - Anything that fails any check gets a plain 404, the same as a path that doesn't exist.
 *  - Key change without downtime: put the new value in BRIDGE_SECRET and the old one in BRIDGE_SECRET_PREVIOUS on
 *    v1, then set the new value on the live website, then remove BRIDGE_SECRET_PREVIOUS.
 */

const VERSION = "pwm-bridge/2";
const MAX_SKEW_MS = 60_000;

export const BRIDGE_HEADERS = { kid: "x-bridge-kid", ts: "x-bridge-ts", nonce: "x-bridge-nonce" } as const;

/** The visitor the live website is acting for. */
export type Visitor = { ip: string; userAgent: string | null; customer: string | null;
  /** their random number for the visit counts (the pwm_vid cookie) */
  visitorId?: string | null };

export type BridgeContext = Visitor & {
  /** set when the action signed the customer in (a new token) or out ("") */
  setCustomer?: string;
};

const store = new AsyncLocalStorage<BridgeContext>();

/** The bridged call being served on v1, if any. */
export const bridgeContext = () => store.getStore();

/* ---------- keys ---------- */

type Key = { kid: string; ikm: Buffer };

/** A secret is accepted only as base64url of at least 32 random bytes (256 bits). */
function readSecret(name: string): Key | null {
  const v = process.env[name]?.trim();
  if (!v || !/^[A-Za-z0-9_-]{43,}$/.test(v)) return null;
  const ikm = Buffer.from(v, "base64url");
  if (ikm.length < 32) return null;
  // the key id names the secret without revealing anything about it
  const kid = Buffer.from(hkdfSync("sha512", ikm, Buffer.alloc(0), `${VERSION} key id`, 9)).toString("base64url");
  return { kid, ikm };
}

const currentKey = () => readSecret("BRIDGE_SECRET");
const acceptedKeys = () => [readSecret("BRIDGE_SECRET"), readSecret("BRIDGE_SECRET_PREVIOUS")].filter((k): k is Key => !!k);

/** Why the bridge is off, for the start-up log; null when it is fine. */
export function bridgeSecretProblem() {
  const v = process.env.BRIDGE_SECRET?.trim();
  if (!v) return "BRIDGE_SECRET is not set";
  return currentKey() ? null : "BRIDGE_SECRET must be base64url of at least 32 random bytes";
}

const messageKey = (k: Key, nonce: Buffer, dir: "request" | "response") =>
  Buffer.from(hkdfSync("sha512", k.ikm, nonce, `${VERSION} ${dir}`, 32));

const aadFor = (method: string, path: string, kid: string, ts: string, nonce: string) =>
  Buffer.from([VERSION, method.toUpperCase(), path, kid, ts, nonce].join("\n"));

function seal(key: Buffer, aad: Buffer, plain: Buffer) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  c.setAAD(aad);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]);
}

/** Throws if the box was changed, cut, or sealed with another key. */
function open(key: Buffer, aad: Buffer, box: Buffer) {
  if (box.length < 28) throw new Error("short");
  const d = createDecipheriv("aes-256-gcm", key, box.subarray(0, 12), { authTagLength: 16 });
  d.setAAD(aad);
  d.setAuthTag(box.subarray(box.length - 16));
  return Buffer.concat([d.update(box.subarray(12, box.length - 16)), d.final()]);
}

/** A message: JSON details, then optional raw bytes (an artwork piece). */
function frame(meta: unknown, tail?: Buffer) {
  const m = Buffer.from(JSON.stringify(meta));
  const len = Buffer.alloc(4);
  len.writeUInt32BE(m.length);
  return Buffer.concat([len, m, tail ?? Buffer.alloc(0)]);
}

function unframe(buf: Buffer) {
  const n = buf.readUInt32BE(0);
  if (n > buf.length - 4) throw new Error("bad frame");
  return { meta: JSON.parse(buf.subarray(4, 4 + n).toString("utf8")) as unknown, tail: buf.subarray(4 + n) };
}

/* ---------- sending ---------- */

const sourceUrl = () => process.env.LIVE_SOURCE_URL?.trim().replace(/\/+$/, "") || null;

/** True on the live website: no database here, so shop actions go to v1. */
export const bridged = () => !hasDatabase() && !!sourceUrl() && !!currentKey();

export const bridgeUrl = () => sourceUrl()!;

/** The reply v1 sent: its status and JSON body. */
export type BridgeReply<T = unknown> = { status: number; body: T };

/** Seals one request to the other site; `openReply` opens its answer to exactly this request (and throws on anything else). */
export function sealRequest(method: string, path: string, meta: unknown, tail?: Buffer) {
  const key = currentKey();
  if (!key) throw new Error("BRIDGE_SECRET is not set");
  const nonceBuf = randomBytes(32), nonce = nonceBuf.toString("base64url"), ts = String(Date.now());
  const aad = aadFor(method, path, key.kid, ts, nonce);
  return {
    headers: {
      [BRIDGE_HEADERS.kid]: key.kid, [BRIDGE_HEADERS.ts]: ts, [BRIDGE_HEADERS.nonce]: nonce,
      "content-type": "application/octet-stream",
    },
    body: seal(messageKey(key, nonceBuf, "request"), aad, frame(meta, tail)),
    openReply<T>(box: Buffer): BridgeReply<T> {
      const { meta: m } = unframe(open(messageKey(key, nonceBuf, "response"), aad, box));
      const r = z.object({ status: z.number().int().min(100).max(599), body: z.unknown() }).parse(m);
      return r as BridgeReply<T>;
    },
  };
}

/**
 * Sends one sealed message to the other site and opens its sealed answer. Throws when the site can't be reached or the
 * answer doesn't open. `timeoutMs` is the whole call's budget: every further try only gets what is left of it.
 */
export async function sendSealed<T>(base: string, method: "POST" | "PUT", path: string, meta: Record<string, unknown>, tail: Buffer | undefined, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  const send = async () => {
    // a fresh nonce, timestamp and keys for every attempt
    const msg = sealRequest(method, path, meta, tail);
    const res = await fetch(`${base}${path}`, {
      method, headers: msg.headers, body: new Uint8Array(msg.body), cache: "no-store",
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    });
    return { res, msg };
  };
  let { res, msg } = await send();
  // Two answers mean the action never ran, so another try (freshly sealed) can't run it twice:
  //  - 404: the other site refused the message before opening the call (see openSealed and the bridge routes). Most often
  //    it was asleep and Render held the request while it woke, so the timestamp was over 60 s old when it was read.
  //    Tried once more only: a second refusal is a real one.
  //  - 502/503: Render's front door could not reach the site (still waking, or restarting). It can answer like
  //    this for a minute or more, so it is tried every 4 seconds for as long as the budget lasts.
  // A try only happens if enough of the budget is left for it to be worth it.
  for (let refused = false; res.status === 404 ? !refused : res.status === 502 || res.status === 503;) {
    const wait = res.status === 404 ? 0 : 4_000;
    if (deadline - Date.now() <= wait + 5_000) break;
    refused ||= res.status === 404;
    await res.body?.cancel().catch(() => {});
    if (wait) await new Promise(r => setTimeout(r, wait));
    ({ res, msg } = await send());
  }
  if (res.status !== 200) throw new Error(`${new URL(base).host} answered ${res.status}`);
  // throws if the answer was changed or did not come from a server holding the secret
  return msg.openReply<T>(Buffer.from(await res.arrayBuffer()));
}

/* ---------- receiving ---------- */

const VisitorSchema = z.object({
  ip: z.string().min(1).max(100),
  userAgent: z.string().max(300).nullable(),
  customer: z.string().max(2000).nullable(),
  visitorId: z.string().regex(/^[\w-]{8,64}$/).nullish().catch(null),
});

const g = globalThis as unknown as { __pwmBridgeNonces?: Map<string, number> };

/** Remembers a nonce; false when it was already used. */
async function firstUse(nonce: string, ts: number) {
  if (hasDatabase()) {
    // rows are cleared after a day; the timestamp check covers older replays
    const fresh = await getDb().execute(sql`
      insert into rate_limits (key, window_start, count)
      values (${`bridge-nonce:${nonce}`}, to_timestamp(${ts / 1000}), 1)
      on conflict (key, window_start) do nothing
      returning count`);
    return fresh.rows.length > 0;
  }
  // the live website has no database: kept in memory until the timestamp alone would refuse the message. Only messages
  // that opened get here, so strangers can't fill it. A restart forgets them, which could at most repeat a reload.
  const seen = (g.__pwmBridgeNonces ??= new Map());
  const now = Date.now();
  for (const [n, until] of seen) if (until < now) seen.delete(n);
  if (seen.has(nonce)) return false;
  seen.set(nonce, ts + MAX_SKEW_MS);
  return true;
}

/**
 * Opens a sealed request from the other site. null when anything is wrong (no secret here, unknown key, stale or
 * future timestamp, changed bytes, a nonce already used): the caller answers 404.
 * The sender counts on that: a 404 means no action ran, so it may try once more with a fresh seal (sendSealed).
 * Errors from the action itself must go back sealed (reply), never as a plain 404.
 */
export async function openSealed(req: Request, path: string, maxBytes: number) {
  const h = req.headers;
  const kid = h.get(BRIDGE_HEADERS.kid) ?? "", ts = h.get(BRIDGE_HEADERS.ts) ?? "", nonce = h.get(BRIDGE_HEADERS.nonce) ?? "";
  if (!/^[A-Za-z0-9_-]{12}$/.test(kid) || !/^\d{13}$/.test(ts) || !/^[A-Za-z0-9_-]{43}$/.test(nonce)) return null;
  const key = acceptedKeys().find(k => k.kid === kid);
  if (!key) return null;
  if (Math.abs(Date.now() - Number(ts)) > MAX_SKEW_MS) return null;
  if (Number(h.get("content-length")) > maxBytes) return null;
  const box = Buffer.from(await req.arrayBuffer());
  if (box.length > maxBytes) return null;

  const nonceBuf = Buffer.from(nonce, "base64url");
  const aad = aadFor(req.method, path, kid, ts, nonce);
  let meta: unknown, tail: Buffer;
  try {
    ({ meta, tail } = unframe(open(messageKey(key, nonceBuf, "request"), aad, box)));
  } catch {
    return null;
  }

  if (!(await firstUse(nonce, Number(ts)))) return null; // one use only

  return {
    meta: meta as Record<string, unknown>,
    tail,
    /** The sealed answer: only the site that sent this request can open it. */
    reply(status: number, body: unknown) {
      const sealed = seal(messageKey(key, nonceBuf, "response"), aad, frame({ status, body }));
      return new Response(new Uint8Array(sealed), {
        status: 200,
        headers: { "content-type": "application/octet-stream", "cache-control": "no-store" },
      });
    },
  };
}

/** v1: opens a visitor's shop action from the live website; null (answer 404) when anything is wrong, as in openSealed. */
export async function openRequest(req: Request, path: string, maxBytes: number) {
  if (!hasDatabase()) return null;
  const msg = await openSealed(req, path, maxBytes);
  const visitor = VisitorSchema.safeParse((msg?.meta as { visitor?: unknown } | null | undefined)?.visitor);
  return msg && visitor.success ? { ...msg, visitor: visitor.data } : null;
}

/** v1: runs a bridged call with the visitor's details from the live website. */
export function runBridged<T>(visitor: Visitor, fn: (ctx: BridgeContext) => Promise<T>) {
  const ctx: BridgeContext = { ...visitor };
  return store.run(ctx, () => fn(ctx));
}
