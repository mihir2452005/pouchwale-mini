import "server-only";
import { sql } from "drizzle-orm";
import { getDb, hasDatabase } from "./db";
import { log } from "./errors";

/**
 * Hourly tidy-up on the server with the database (started in src/instrumentation.ts). Safe with several instances:
 * only the one that gets the lock does the work each time.
 *  - Anonymous visit counts older than 400 days go (the dashboard shows at most a year).
 *  - The customer journey goes after the same time: its steps, the pouches designed, and whose browser it was once no step of it is left.
 *  - The single presses of buttons in the shop go after 90 days.
 *  - The OTP history and ended customer logins older than 400 days go.
 *  - Old rate-limit windows and expired admin sessions go.
 */

/** Written on an order closed by src/server/missed-payments.ts; a later payment opens it again. */
export const AUTO_CANCEL_NOTE = "Not paid within 48 hours; closed automatically";
const EVENT_DAYS = 400, PRESS_DAYS = 90;

export async function housekeeping() {
  if (!hasDatabase()) return;
  try {
    const done = await getDb().transaction(async tx => {
      const lock = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(727003) as ok`);
      if (!lock.rows[0]?.ok) return null; // another instance is on it
      const events = await tx.execute(sql`delete from events where created_at < now() - make_interval(days => ${EVENT_DAYS})`);
      const steps = await tx.execute(sql`delete from journey_steps where last_at < now() - make_interval(days => ${EVENT_DAYS})`);
      await tx.execute(sql`delete from design_looks where last_at < now() - make_interval(days => ${EVENT_DAYS})`);
      await tx.execute(sql`delete from presses where at < now() - make_interval(days => ${PRESS_DAYS})`);
      await tx.execute(sql`delete from visitor_links v where linked_at < now() - make_interval(days => ${EVENT_DAYS}) and not exists (select 1 from journey_steps j where j.visitor_id = v.visitor_id)`);
      const otps = await tx.execute(sql`delete from customer_otps where created_at < now() - make_interval(days => ${EVENT_DAYS})`);
      const logins = await tx.execute(sql`delete from customer_sessions where expires_at < now() - make_interval(days => ${EVENT_DAYS})`);
      const limits = await tx.execute(sql`delete from rate_limits where window_start < now() - interval '1 day' or (key like 'bridge-nonce:%' and window_start < now() - interval '1 hour')`);
      const sessions = await tx.execute(sql`delete from admin_sessions where expires_at < now()`);
      return { events: events.rowCount ?? 0, journeySteps: steps.rowCount ?? 0, otps: otps.rowCount ?? 0, customerLogins: logins.rowCount ?? 0, rateLimits: limits.rowCount ?? 0, sessions: sessions.rowCount ?? 0 };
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
