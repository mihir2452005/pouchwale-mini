import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { eq, and, isNull, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { getDb, schema } from "./db";
import { ADMIN_COOKIE, adminFromToken, blockedFor2fa, twoFactorMissing, type Admin } from "./auth";
import { rateLimit } from "./rate-limit";
import { sha256 } from "./crypto";
import { offsetFrom } from "@/lib/params";
import { AppError, badRequest, forbidden, log, tooMany, unauthorized } from "./errors";
import { tooManyCalls } from "./flood";
import { ALL_PERMISSIONS, SCOPE_NEEDS, isPermission, type ApiScope, type Permission } from "./permissions";
import { clientIpFrom } from "./client-ip";

/**
 * Who is calling an /api/v1 endpoint:
 *  - another app or page with an API key:  Authorization: Bearer pwk_…   (read-only scopes)
 *  - a logged-in admin in the browser:     the admin session cookie      (their permissions)
 */
export type Caller =
  | { kind: "apikey"; keyId: string; name: string; scopes: ApiScope[] }
  | { kind: "admin"; admin: Admin }
  | { kind: "public" };

export async function resolveCaller(req: Request): Promise<Caller> {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) {
    const key = auth.slice(7).trim();
    const k = schema.apiKeys, u = schema.adminUsers;
    const [row] = await getDb().select({ key: k, maker: u, role: schema.roles }).from(k)
      .leftJoin(u, eq(u.id, k.createdBy))
      .leftJoin(schema.roles, eq(schema.roles.id, u.roleId))
      .where(and(eq(k.keyHash, sha256(key)), isNull(k.revokedAt), sql`(${k.expiresAt} is null or ${k.expiresAt} > now())`)).limit(1);
    // a key is only as good as the admin who made it: gone or disabled, and it stops working
    if (!row || !row.maker || !row.maker.enabled) throw unauthorized("That API key is not valid, has expired or has been revoked.");
    // nor while its maker is locked out of the panel (a password to change, or required two-step login not set up)
    if (row.maker.mustChangePassword || twoFactorMissing({ twoFactor: Boolean(row.maker.totpEnabledAt), twoFactorExempt: row.maker.totpExempt })) {
      throw unauthorized("This key's admin must finish signing in (new password or two-step login) before it works again.");
    }
    // a leaked or runaway key can't hammer the database: 600 calls per 10 minutes
    await rateLimit(`apikey:${row.key.id}`, 600, 600);
    // and it reads only what its maker can still see today (a demoted admin's keys shrink with them)
    const makerPerms = row.maker.isSuperadmin ? ALL_PERMISSIONS : (row.role?.permissions ?? []).filter(isPermission);
    const scopes = (row.key.scopes as ApiScope[]).filter(sc => { const need = SCOPE_NEEDS[sc]; return !need || makerPerms.includes(need); });
    // record use at most once a minute per key
    await getDb().update(k).set({ lastUsedAt: new Date() })
      .where(and(eq(k.id, row.key.id), sql`(${k.lastUsedAt} is null or ${k.lastUsedAt} < now() - interval '1 minute')`));
    // reads with a key are written down (which key, what, from where), once a minute per key and address, so a
    // polling app doesn't fill the log
    const url = new URL(req.url);
    const target = `${url.pathname}${url.search}`.slice(0, 300);
    const firstThisMinute = await rateLimit(`apikey-log:${row.key.id}:${sha256(target)}`, 1, 60).then(() => true, () => false);
    if (firstThisMinute) {
      await getDb().insert(schema.auditLog).values({
        actorId: row.maker.id, actorEmail: row.maker.email, action: "apikey.read", target,
        after: { key: row.key.name, prefix: row.key.prefix, ip: clientIpFrom(req.headers) },
      });
    }
    return { kind: "apikey", keyId: row.key.id, name: row.key.name, scopes };
  }
  const admin = await adminFromToken((await cookies()).get(ADMIN_COOKIE)?.value);
  // an admin who still has to switch on required two-step login gets no API access with their cookie
  return admin && !blockedFor2fa(admin) ? { kind: "admin", admin } : { kind: "public" };
}

/**
 * Reads a request body of at most `max` bytes. A Content-Length is required and checked first, and the body is
 * counted as it streams in, so a huge or endless upload is cut off instead of being held in memory.
 */
export async function readBodyLimited(req: Request, max: number, tooBig = "Each piece is at most 4 MB."): Promise<Buffer> {
  const len = req.headers.get("content-length");
  if (len === null || !/^\d{1,12}$/.test(len)) throw badRequest("Send the piece with a Content-Length.");
  if (Number(len) > max) throw badRequest(tooBig);
  return readUpTo(req, max, tooBig);
}

/** The body, cut off as soon as it passes `max` bytes. For senders that may leave out Content-Length (payment and WhatsApp messages). */
export async function readUpTo(req: Request, max: number, tooBig: string): Promise<Buffer> {
  if (Number(req.headers.get("content-length")) > max) throw badRequest(tooBig);
  const reader = req.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { await reader.cancel().catch(() => {}); throw badRequest(tooBig); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Read access: an API key needs the scope, an admin needs the matching permission. */
export function requireRead(caller: Caller, scope: ApiScope, perm: Permission) {
  if (caller.kind === "public") throw unauthorized("Send an API key: Authorization: Bearer <key>.");
  const ok = caller.kind === "apikey" ? caller.scopes.includes(scope) : caller.admin.permissions.includes(perm);
  if (!ok) throw forbidden(caller.kind === "apikey" ? `This API key does not have the ${scope} scope.` : undefined);
}

/** Not counted per connection: the other site, Razorpay and WhatsApp send everything from a few addresses, and uploads have limits of their own. */
const OWN_LIMITS = /^\/api\/v1\/(bridge|live-refresh|live-snapshot|visits|media|artwork|admin|pipeline|payments|whatsapp)(\/|$)/;

type Handler<C> = (req: Request, ctx: C & { requestId: string }) => Promise<Response>;

/** Wraps a route handler: request id, one error shape, no stack traces to the client, one log line per failure. */
export function route<C = object>(handler: Handler<C>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    try {
      if (!OWN_LIMITS.test(new URL(req.url).pathname) && tooManyCalls(req.headers, 4)) throw tooMany();
      const res = await handler(req, { ...ctx, requestId });
      res.headers.set("x-request-id", requestId);
      return res;
    } catch (err) {
      const { status, body } = errorPayload(err, requestId, new URL(req.url).pathname);
      return Response.json(body, { status, headers: { "x-request-id": requestId, "cache-control": "no-store" } });
    }
  };
}

/** The one error shape for a thrown error, logging the unexpected ones. */
export function errorPayload(err: unknown, requestId: string, path: string) {
  let status = 500, code = "internal", message = "Something went wrong. Try again in a moment.";
  if (err instanceof AppError) ({ status, code, message } = err);
  else if (err instanceof ZodError) { status = 400; code = "invalid_input"; message = err.issues[0]?.message ?? "Invalid input."; }
  else log("error", "api error", { requestId, path, err: err instanceof Error ? err.stack : String(err) });
  return { status, body: { error: { code, message } } };
}

/** Paging for every list: ?limit (1–100, default 25) and ?offset. */
export function paging(url: URL) {
  const limit = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get("limit"))) || 25));
  const offset = offsetFrom(url.searchParams.get("offset"));
  return { limit, offset };
}

export const json = (data: unknown, init: ResponseInit = {}) =>
  Response.json(data, { ...init, headers: { "cache-control": "no-store", ...init.headers } });
