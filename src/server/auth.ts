import "server-only";
import { bridgeContext } from "./bridge";
import { clientIpFrom } from "./client-ip";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { randomToken, sha256 } from "./crypto";
import { rememberBrowser } from "./admin-device";
import { forbidden, unauthorized } from "./errors";
import { ALL_PERMISSIONS, isPermission, managedLogin, type Permission } from "./permissions";

export const ADMIN_COOKIE = "pwm_admin";
const SESSION_DAYS = 7;
/** a session unused this long ends, even inside its 7 days */
const IDLE_HOURS = 12;

export type Admin = {
  id: string; email: string; name: string; isSuperadmin: boolean;
  roleId: string | null; roleName: string | null; permissions: Permission[];
  /** two-step login (an authenticator app code) is switched on for this admin */
  twoFactor: boolean;
  /** a superadmin removed two-step login for them: they may log in without it even while the site requires it */
  twoFactorExempt: boolean;
  /** signed in with a starting or reset password that someone else saw: must choose their own first */
  mustChangePassword: boolean;
};

/**
 * ADMIN_REQUIRE_2FA=true: every admin must switch on two-step login. Until they do, they can only reach
 * "Your account" (to set it up), change their password and log out. A superadmin can remove it for one admin
 * (Admins & roles → Remove two-step login).
 */
export const twoFactorRequired = () => process.env.ADMIN_REQUIRE_2FA === "true";
/** The site asks this admin for two-step login and they have not switched it on. */
export const twoFactorMissing = (a: { twoFactor: boolean; twoFactorExempt: boolean }) => twoFactorRequired() && !a.twoFactor && !a.twoFactorExempt;
/**
 * Not allowed past "Your account" yet: a starting or reset password still to change, or two-step login still to
 * switch on while it is required. Neither is asked of a login the superadmins look after.
 */
export const blockedFor2fa = (admin: Admin) => !managedLogin(admin) && (admin.mustChangePassword || twoFactorMissing(admin));
/**
 * The shop's main login (as the SHA-256 of its email, so the address isn't in the code): it can't be deleted,
 * disabled or lose superadmin, whoever asks.
 */
const OWNER = "ca0df053652e222208b7f05e91185d59f78f115cde9e3e253ba2cf2f2b2a9913";
export const isOwner = (email: string) => sha256(email.trim().toLowerCase()) === OWNER;
/** Where an admin who is blocked is sent, and why. */
const setupPage = (admin: Admin) => admin.mustChangePassword ? "/admin/account?password=1" : "/admin/account?setup2fa=1";
/** Where someone trying v1's shop with this admin login is sent first, or null when the login is good. */
export const adminDetour = (admin: Admin | null) => !admin ? "/admin/login?ended=1" : blockedFor2fa(admin) ? setupPage(admin) : null;

export async function clientInfo() {
  // a call bridged from the live website: the visitor's details came with it (see bridge.ts)
  const bridge = bridgeContext();
  if (bridge) return { ip: bridge.ip, userAgent: bridge.userAgent };
  const h = await headers();
  const ip = clientIpFrom(h);
  return { ip, userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}

export async function createSession(adminId: string) {
  const token = randomToken();
  const { ip, userAgent } = await clientInfo();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 864e5);
  const db = getDb();
  await db.insert(schema.adminSessions).values({ tokenHash: sha256(token), adminId, expiresAt, ip, userAgent });
  await db.update(schema.adminUsers).set({ lastLoginAt: new Date() }).where(eq(schema.adminUsers.id, adminId));
  // housekeeping: drop expired sessions
  await db.delete(schema.adminSessions).where(sql`${schema.adminSessions.expiresAt} < now()`);
  (await cookies()).set(ADMIN_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: expiresAt,
  });
  await rememberBrowser(adminId);
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) await getDb().delete(schema.adminSessions).where(eq(schema.adminSessions.tokenHash, sha256(token)));
  jar.delete(ADMIN_COOKIE);
}

/** Looks up the admin behind a session token. Disabled admins and expired sessions count as logged out. */
export async function adminFromToken(token: string | undefined): Promise<Admin | null> {
  if (!token) return null;
  const db = getDb();
  const [row] = await db
    .select({ u: schema.adminUsers, role: schema.roles, s: schema.adminSessions })
    .from(schema.adminSessions)
    .innerJoin(schema.adminUsers, eq(schema.adminUsers.id, schema.adminSessions.adminId))
    .leftJoin(schema.roles, eq(schema.roles.id, schema.adminUsers.roleId))
    .where(and(
      eq(schema.adminSessions.tokenHash, sha256(token)),
      gt(schema.adminSessions.expiresAt, sql`now()`), // the database's clock: no Date read while a page is pre-rendered
      sql`coalesce(${schema.adminSessions.lastSeenAt}, ${schema.adminSessions.createdAt}) > now() - make_interval(hours => ${IDLE_HOURS})`,
    ))
    .limit(1);
  if (!row || !row.u.enabled) return null;
  // in use: keep it alive (written at most every 5 minutes)
  await db.update(schema.adminSessions).set({ lastSeenAt: sql`now()` })
    .where(and(eq(schema.adminSessions.tokenHash, row.s.tokenHash),
      sql`coalesce(${schema.adminSessions.lastSeenAt}, ${schema.adminSessions.createdAt}) < now() - interval '5 minutes'`));
  const permissions = row.u.isSuperadmin ? ALL_PERMISSIONS : (row.role?.permissions ?? []).filter(isPermission);
  return {
    id: row.u.id, email: row.u.email, name: row.u.name, isSuperadmin: row.u.isSuperadmin,
    roleId: row.u.roleId, roleName: row.u.isSuperadmin ? "Superadmin" : row.role?.name ?? null, permissions,
    twoFactor: Boolean(row.u.totpEnabledAt),
    twoFactorExempt: row.u.totpExempt,
    mustChangePassword: row.u.mustChangePassword,
  };
}

/** The logged-in admin for this request (read once per request). */
export const getAdmin = cache(async () => adminFromToken((await cookies()).get(ADMIN_COOKIE)?.value));

/** One permission, or a list of which any one is enough. */
type Needed = Permission | readonly Permission[];
export const can = (admin: Admin | null, perm: Needed) => [perm].flat().some(p => admin?.permissions.includes(p));

/** For admin pages: sends logged-out visitors to the login page and shows "no access" for a missing permission. */
export async function requireAdminPage(perm?: Needed, { allowWithout2fa = false } = {}) {
  const admin = await getAdmin();
  if (!admin) redirect("/admin/login");
  if (!allowWithout2fa && blockedFor2fa(admin)) redirect(setupPage(admin));
  if (perm && !can(admin, perm)) redirect("/admin?denied=" + encodeURIComponent([perm].flat()[0]));
  return admin;
}

/** For Server Actions: the backend check that matters (hiding a button is only convenience). */
export async function requireAdminAction(perm?: Needed, { allowWithout2fa = false } = {}) {
  const admin = await getAdmin();
  if (!admin) throw unauthorized();
  if (!allowWithout2fa && blockedFor2fa(admin)) {
    throw forbidden(admin.mustChangePassword ? "Choose your own password first (Your account)." : "Switch on two-step login first (Your account).");
  }
  if (perm && !can(admin, perm)) throw forbidden();
  return admin;
}
