import "server-only";
import { and, asc, desc, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "./db";

/** Reads for the admin-only screens: team, roles, API keys and the audit log. */

export async function listTeam() {
  const db = getDb();
  const [users, roles] = await Promise.all([
    db.select({
      id: schema.adminUsers.id, name: schema.adminUsers.name, email: schema.adminUsers.email, roleId: schema.adminUsers.roleId, permissions: schema.adminUsers.permissions,
      isSuperadmin: schema.adminUsers.isSuperadmin, enabled: schema.adminUsers.enabled, lastLoginAt: schema.adminUsers.lastLoginAt,
      twoFactor: sql<boolean>`${schema.adminUsers.totpEnabledAt} is not null`, twoFactorExempt: schema.adminUsers.totpExempt,
    }).from(schema.adminUsers).orderBy(asc(schema.adminUsers.name)),
    db.select().from(schema.roles).orderBy(asc(schema.roles.name)),
  ]);
  return { users, roles };
}

export async function listApiKeys() {
  return getDb().select({
    id: schema.apiKeys.id, name: schema.apiKeys.name, prefix: schema.apiKeys.prefix, scopes: schema.apiKeys.scopes,
    lastUsedAt: schema.apiKeys.lastUsedAt, revokedAt: schema.apiKeys.revokedAt, createdAt: schema.apiKeys.createdAt,
    expiresAt: schema.apiKeys.expiresAt, daysLeft: sql<number | null>`ceil(extract(epoch from ${schema.apiKeys.expiresAt} - now()) / 86400)::int`,
  }).from(schema.apiKeys).orderBy(sql`${schema.apiKeys.revokedAt} is not null or coalesce(${schema.apiKeys.expiresAt} <= now(), false)`, desc(schema.apiKeys.createdAt));
}

export async function listAudit(p: { q?: string; from?: Date; to?: Date; limit: number; offset: number }) {
  const a = schema.auditLog;
  const where: SQL[] = [];
  if (p.q) { const like = `%${p.q.replace(/[%_\\]/g, m => "\\" + m)}%`; where.push(or(ilike(a.action, like), ilike(a.target, like), ilike(a.actorEmail, like))!); }
  if (p.from) where.push(gte(a.createdAt, p.from));
  if (p.to) where.push(lte(a.createdAt, p.to));
  const cond = where.length ? and(...where) : undefined;
  const db = getDb();
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(a).where(cond).orderBy(desc(a.createdAt), desc(a.id)).limit(p.limit).offset(p.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(a).where(cond),
  ]);
  return { rows, total };
}

/** Per role: how many logins have it, and how many of those have their own access instead. */
export async function roleUserCounts() {
  const rows = await getDb().select({ roleId: schema.adminUsers.roleId, n: sql<number>`count(*)::int`, own: sql<number>`count(${schema.adminUsers.permissions})::int` })
    .from(schema.adminUsers).where(sql`${schema.adminUsers.roleId} is not null`).groupBy(schema.adminUsers.roleId);
  return Object.fromEntries(rows.map(r => [r.roleId!, { n: r.n, own: r.own }]));
}
