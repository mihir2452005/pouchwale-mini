import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { eq, and, isNull, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { getDb, schema } from "./db";
import { ADMIN_COOKIE, adminFromToken, blockedFor2fa, type Admin } from "./auth";
import { sha256 } from "./crypto";
import { AppError, forbidden, log, unauthorized } from "./errors";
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
    // and it reads only what its maker can still see today (a demoted admin's keys shrink with them)
    const makerPerms = row.maker.isSuperadmin ? ALL_PERMISSIONS : (row.role?.permissions ?? []).filter(isPermission);
    const scopes = (row.key.scopes as ApiScope[]).filter(sc => { const need = SCOPE_NEEDS[sc]; return !need || makerPerms.includes(need); });
    // record use at most once a minute per key
    await getDb().update(k).set({ lastUsedAt: new Date() })
      .where(and(eq(k.id, row.key.id), sql`(${k.lastUsedAt} is null or ${k.lastUsedAt} < now() - interval '1 minute')`));
    // every read with a key is written down: which key, what, from where
    const url = new URL(req.url);
    await getDb().insert(schema.auditLog).values({
      actorId: row.maker.id, actorEmail: row.maker.email, action: "apikey.read", target: `${url.pathname}${url.search}`.slice(0, 300),
      after: { key: row.key.name, prefix: row.key.prefix, ip: clientIpFrom(req.headers) },
    });
    return { kind: "apikey", keyId: row.key.id, name: row.key.name, scopes };
  }
  const admin = await adminFromToken((await cookies()).get(ADMIN_COOKIE)?.value);
  // an admin who still has to switch on required two-step login gets no API access with their cookie
  return admin && !blockedFor2fa(admin) ? { kind: "admin", admin } : { kind: "public" };
}

/** Read access: an API key needs the scope, an admin needs the matching permission. */
export function requireRead(caller: Caller, scope: ApiScope, perm: Permission) {
  if (caller.kind === "public") throw unauthorized("Send an API key: Authorization: Bearer <key>.");
  const ok = caller.kind === "apikey" ? caller.scopes.includes(scope) : caller.admin.permissions.includes(perm);
  if (!ok) throw forbidden(caller.kind === "apikey" ? `This API key does not have the ${scope} scope.` : undefined);
}

type Handler<C> = (req: Request, ctx: C & { requestId: string }) => Promise<Response>;

/** Wraps a route handler: request id, one error shape, no stack traces to the client, one log line per failure. */
export function route<C = object>(handler: Handler<C>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") ?? randomUUID();
    try {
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
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 25));
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
  return { limit, offset };
}

export const json = (data: unknown, init: ResponseInit = {}) =>
  Response.json(data, { ...init, headers: { "cache-control": "no-store", ...init.headers } });
