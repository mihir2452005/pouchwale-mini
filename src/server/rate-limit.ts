import "server-only";
import { sql } from "drizzle-orm";
import { getDb, hasDatabase } from "./db";
import { tooMany } from "./errors";

/**
 * Fixed-window rate limit kept in Postgres, so it holds across several server instances.
 * Throws a 429 AppError when `key` has been used more than `max` times in the current window.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number) {
  if (!hasDatabase()) return; // the live site: no database, nothing is stored
  const db = getDb();
  const res = await db.execute<{ count: number; left: number }>(sql`
    insert into rate_limits (key, window_start, count)
    values (${key}, to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}) * ${windowSeconds}), 1)
    on conflict (key, window_start) do update set count = rate_limits.count + 1
    returning count, ceil(extract(epoch from window_start) + ${windowSeconds} - extract(epoch from now()))::int as left`);
  // now and then, clear windows older than a day
  if (Math.random() < 0.01) await db.execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`);
  if (Number(res.rows[0]?.count ?? 0) > max) throw tooMany(Number(res.rows[0]?.left) || undefined);
}

/**
 * OTP_NO_SEND_LIMITS=true, for testing: one person can ask for any number of OTPs, sample kits, orders and so on (not
 * artwork uploads or chat messages, which fill the database and the team's inbox). The
 * shop-wide ceilings stay (they protect the SMS balance and the inbox), and so do the limits on wrong codes and passwords.
 */
export const testingUnlimited = () => process.env.OTP_NO_SEND_LIMITS?.trim().toLowerCase() === "true";

/** rateLimit for what one visitor or mobile may do; lifted while testing. Never use it for guessing codes or passwords. */
export async function visitorLimit(key: string, max: number, windowSeconds: number) {
  if (!testingUnlimited()) await rateLimit(key, max, windowSeconds);
}

/** Takes back one use counted by rateLimit in the current window, when what it was for did not happen. */
export async function giveBack(key: string, windowSeconds: number) {
  if (!hasDatabase()) return;
  await getDb().execute(sql`
    update rate_limits set count = greatest(count - 1, 0)
    where key = ${key} and window_start = to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}) * ${windowSeconds})`);
}

/**
 * Like rateLimit, but counts an amount (megabytes, say) instead of calls: throws a 429 when this use would take
 * `key` past `max` in the current window. Nothing is counted when it is refused.
 */
export async function spendAllowance(key: string, amount: number, max: number, windowSeconds: number) {
  if (!hasDatabase()) return;
  const add = Math.max(1, Math.ceil(amount));
  const res = await getDb().execute<{ count: number }>(sql`
    insert into rate_limits (key, window_start, count)
    values (${key}, to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}) * ${windowSeconds}), ${add})
    on conflict (key, window_start) do update set count = rate_limits.count + ${add}
      where rate_limits.count + ${add} <= ${max}
    returning count`);
  if (!res.rows.length || Number(res.rows[0].count) > max) throw tooMany();
}
