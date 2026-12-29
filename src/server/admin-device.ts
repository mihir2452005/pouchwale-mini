import "server-only";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { randomToken, sha256 } from "./crypto";
import { getDb, schema } from "./db";
import { hasSettingsSecret, openToken, signToken } from "./secrets";

/**
 * Browsers an admin has logged in with before ("known"). A new one needs a code as well (admin-login-code.ts).
 *  - A known browser has its own allowance of login tries, so a stranger's wrong tries can't lock the admin out.
 *  - A new browser needs more than the password: the authenticator app's code, or else a code sent by email.
 * It is a sealed cookie (see signToken), so nothing is stored. A known browser is forgotten when the password or the
 * two-step login changes.
 */
export type LoginUser = Pick<typeof schema.adminUsers.$inferSelect, "id" | "email" | "name" | "passwordHash" | "totpSecret">;

const KNOWN_DAYS = 60;
export const PATH = "/admin";
/** one cookie per admin, so two people can share an office computer */
const knownCookie = (adminId: string) => `pwm_known_${sha256(adminId).slice(0, 12)}`;
export const stateOf = (u: LoginUser) => sha256(`${u.passwordHash}|${u.totpSecret ?? ""}`);
export const options = (maxAge: number) => ({ httpOnly: true, sameSite: "strict" as const, secure: process.env.NODE_ENV === "production", path: PATH, maxAge });

/** This browser's own id when `user` has logged in with it before, else null. */
export async function knownBrowser(user: LoginUser): Promise<string | null> {
  if (!hasSettingsSecret()) return null;
  const t = openToken<{ a: string; s: string; d: string }>("admin-known", (await cookies()).get(knownCookie(user.id))?.value);
  return t && t.a === user.id && t.s === stateOf(user) ? t.d : null;
}

/** After a finished login: this browser is known from now on (60 days after its last login). */
export async function rememberBrowser(adminId: string) {
  if (!hasSettingsSecret()) return;
  const [user] = await getDb().select().from(schema.adminUsers).where(eq(schema.adminUsers.id, adminId));
  if (!user) return;
  const ttl = KNOWN_DAYS * 86400;
  (await cookies()).set(knownCookie(adminId), signToken("admin-known", { a: adminId, s: stateOf(user), d: (await knownBrowser(user)) ?? randomToken() }, ttl), options(ttl));
}
