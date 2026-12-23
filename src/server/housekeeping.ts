import "server-only";
import { sql } from "drizzle-orm";
import { getDb, hasDatabase } from "./db";
import { log } from "./errors";

/**
 * Hourly tidy-up on the server with the database (started in src/instrumentation.ts). Safe with several instances:
 * only the one that gets the lock does the work each time.
 *  - Orders still waiting for their Razorpay payment after 48 hours are closed (a later payment reopens them).
 *  - Sample kits whose shipping was not paid in 48 hours are closed (a later payment makes them new again).
 *  - Anonymous visit counts older than 400 days go (the dashboard shows at most a year).
 *  - The OTP history and ended customer logins older than 400 days go.
 *  - Old rate-limit windows and expired admin sessions go.
 */

export const AUTO_CANCEL_NOTE = "Not paid within 48 hours; closed automatically";
const PENDING_HOURS = 48;
const EVENT_DAYS = 400;

export async function housekeeping() {
  if (!hasDatabase()) return;
  try {
    const done = await getDb().transaction(async tx => {
      const lock = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(727003) as ok`);
      if (!lock.rows[0]?.ok) return null; // another instance is on it
      const closed = await tx.execute(sql`
        with stale as (
          update orders set status = 'cancelled', payment_status = 'failed', updated_at = now()
          where payment_status in ('pending', 'failed') and status = 'placed' and placed_at < now() - make_interval(hours => ${PENDING_HOURS})
          returning id)
        insert into order_events (order_id, status, note) select id, 'cancelled', ${AUTO_CANCEL_NOTE} from stale`);
      const kits = await tx.execute(sql`update leads set status = 'closed', updated_at = now()
        where payment_status = 'pending' and status = 'new' and created_at < now() - make_interval(hours => ${PENDING_HOURS})`);
      const events = await tx.execute(sql`delete from events where created_at < now() - make_interval(days => ${EVENT_DAYS})`);
      const otps = await tx.execute(sql`delete from customer_otps where created_at < now() - make_interval(days => ${EVENT_DAYS})`);
      const logins = await tx.execute(sql`delete from customer_sessions where expires_at < now() - make_interval(days => ${EVENT_DAYS})`);
      const limits = await tx.execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`);
      const sessions = await tx.execute(sql`delete from admin_sessions where expires_at < now()`);
      return { closedOrders: closed.rowCount ?? 0, closedKits: kits.rowCount ?? 0, events: events.rowCount ?? 0, otps: otps.rowCount ?? 0, customerLogins: logins.rowCount ?? 0, rateLimits: limits.rowCount ?? 0, sessions: sessions.rowCount ?? 0 };
    });
    if (done && Object.values(done).some(n => n > 0)) log("info", "housekeeping", done);
  } catch (err) {
    log("warn", "housekeeping failed", { err: String(err) });
  }
}

/** Runs housekeeping a minute after start, then every hour. */
export function startHousekeeping() {
  const g = globalThis as unknown as { __pwmHousekeeping?: boolean };
  if (g.__pwmHousekeeping) return;
  g.__pwmHousekeeping = true;
  setTimeout(() => void housekeeping(), 60_000).unref();
  setInterval(() => void housekeeping(), 60 * 60_000).unref();
}
