import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { getDb, hasDatabase, schema } from "./db";
import { clientInfo } from "./auth";
import { sha256 } from "./crypto";
import { log } from "./errors";
import type { OtpPurpose, OtpResult } from "./db/schema";

/**
 * The OTP history of each mobile (Admin → Customers → a customer). It records that a code was asked for, never the
 * code. A problem writing it is only logged: it must not stop a customer from getting or using their code.
 */
const quietly = async (what: () => Promise<unknown>) => {
  if (!hasDatabase()) return;
  try { await what(); } catch (err) { log("warn", "otp history not saved", { err: String(err) }); }
};

export const recordOtp = (mobile: string, result: OtpResult, d: { purpose: OtpPurpose | null; provider: string; tx?: string }) =>
  quietly(async () => {
    const { ip, userAgent } = await clientInfo();
    await getDb().insert(schema.customerOtps).values({ mobile, result, purpose: d.purpose, provider: d.provider, txHash: d.tx ? sha256(d.tx) : null, ip, userAgent });
  });

/** A number that has reached its limit: one row per 10 minutes, however often it is asked for, so nobody can fill the table. */
export const recordBlocked = (mobile: string, purpose: OtpPurpose | null) =>
  quietly(async () => {
    const { ip, userAgent } = await clientInfo();
    await getDb().execute(sql`
      insert into customer_otps (mobile, result, purpose, ip, user_agent)
      select ${mobile}, 'blocked', ${purpose}, ${ip}, ${userAgent}
      where not exists (select 1 from customer_otps where mobile = ${mobile} and result = 'blocked' and created_at > now() - interval '10 minutes')`);
  });

/** The code of one text was typed in: right or wrong. */
export const recordOtpTry = (mobile: string, tx: string, right: boolean) =>
  quietly(() => {
    const t = schema.customerOtps;
    return getDb().update(t).set(right ? { verifiedAt: sql`coalesce(${t.verifiedAt}, now())` } : { wrongTries: sql`${t.wrongTries} + 1` })
      .where(and(eq(t.mobile, mobile), eq(t.txHash, sha256(tx))));
  });

const SHOWN = 200;

/** One mobile's sign-ins to Your orders and its OTPs, newest first, with totals over everything kept. */
export async function accessHistory(mobile: string) {
  const db = getDb(), t = schema.customerOtps, cs = schema.customerSessions;
  const [signIns, otps, [otpTotals], [signInTotals]] = await Promise.all([
    db.select({
      id: cs.id, createdAt: cs.createdAt, lastSeenAt: cs.lastSeenAt, ip: cs.ip, userAgent: cs.userAgent,
      state: sql<"open" | "team" | "left" | "expired">`case when ${cs.revokedBy} is not null then 'team' when ${cs.revokedAt} is not null then 'left' when ${cs.expiresAt} <= now() then 'expired' else 'open' end`,
    }).from(cs).where(eq(cs.mobile, mobile)).orderBy(desc(cs.createdAt)).limit(SHOWN),
    db.select({
      id: t.id, createdAt: t.createdAt, purpose: t.purpose, result: t.result, provider: t.provider, wrongTries: t.wrongTries,
      verifiedAt: t.verifiedAt, ip: t.ip, userAgent: t.userAgent,
    }).from(t).where(eq(t.mobile, mobile)).orderBy(desc(t.createdAt)).limit(SHOWN),
    db.select({
      sent: sql<number>`count(*) filter (where ${t.result} = 'sent')::int`,
      used: sql<number>`count(${t.verifiedAt})::int`,
      wrong: sql<number>`coalesce(sum(${t.wrongTries}), 0)::int`,
      failed: sql<number>`count(*) filter (where ${t.result} = 'failed')::int`,
      blocked: sql<number>`count(*) filter (where ${t.result} = 'blocked')::int`,
    }).from(t).where(eq(t.mobile, mobile)),
    db.select({ all: sql<number>`count(*)::int` }).from(cs).where(eq(cs.mobile, mobile)),
  ]);
  return { signIns, otps, totals: { ...otpTotals, signIns: signInTotals.all } };
}
export type AccessHistory = Awaited<ReturnType<typeof accessHistory>>;
