import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { eq, and, isNull, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { getDb, schema } from "./db";
import { ADMIN_COOKIE, adminFromToken, blockedFor2fa, type Admin } from "./auth";
import { sha256 } from "./crypto";
import { AppError, forbidden, log, unauthorized } from "./errors";
import type { ApiScope, Permission } from "./permissions";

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
    const [row] = await getDb().select().from(schema.apiKeys)
      .where(and(eq(schema.apiKeys.keyHash, sha256(key)), isNull(schema.apiKeys.revokedAt))).limit(1);
    if (!row) throw unauthorized("That API key is not valid or has been revoked.");
    // record use at most once a minute per key
    await getDb().update(schema.apiKeys).set({ lastUsedAt: new Date() })
      .where(and(eq(schema.apiKeys.id, row.id), sql`(${schema.apiKeys.lastUsedAt} is null or ${schema.apiKeys.lastUsedAt} < now() - interval '1 minute')`));
    return { kind: "apikey", keyId: row.id, name: row.name, scopes: row.scopes as ApiScope[] };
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
