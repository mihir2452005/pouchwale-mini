import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { indiaDay, isWorkingDay } from "@/lib/pipeline";
import { mailCustomer } from "./customer-mail";
import { getDb } from "./db";
import { AppError } from "./errors";
import { inTurn } from "./in-turn";
import { getCustomerEmails } from "./integrations";
import { getClosed } from "./order-timer";
import { rateLimit } from "./rate-limit";

/**
 * Emails to customers who have something left to do: pay again, send the artwork, answer our design. Run by the 5-minute
 * timer of the pipeline. What was sent is read from the order's message log, so a restart never sends one twice.
 */

const HOUR = 3600000, DAY = 24 * HOUR;
const FAILED_AFTER = 15 * 60000;
const FIRST = 2 * DAY, AGAIN = 3 * DAY, MAX = 2;
/** Nothing is sent about something older: the team has to call by then (the morning list names them). */
const TOO_OLD = 14 * DAY;
const FROM_HOUR = 10, TO_HOUR = 18;

type Kind = "paymentFailed" | "artworkReminder" | "approvalReminder";
/** `since` and `last` in milliseconds */
type Row = { id: string; since: number; tries: number; last: number | null };

/** Each lists orders as (id, since): since when we wait for the customer. */
const WAITING: Record<Kind, SQL> = {
  // not when the same mobile has ordered again since: that order is the one that counts
  paymentFailed: sql`select o.id, o.updated_at as since from orders o
    where o.status = 'placed' and o.payment_status = 'failed'
      and not exists (select 1 from orders n where n.mobile = o.mobile and n.placed_at > o.placed_at)`,
  // since the last thing that happened on the order: placed, paid, part of the artwork sent, a new file asked for
  artworkReminder: sql`select o.id, greatest(o.placed_at, max(e.created_at)) as since from orders o left join order_events e on e.order_id = o.id
    where o.status = 'placed' and o.payment_status in ('paid', 'demo_unpaid') group by o.id`,
  // the same moment as the "Design ready to approve" email: nothing is with the designer any more
  approvalReminder: sql`select o.id, max(j.proof_at) as since from orders o join production_jobs j on j.order_id = o.id and j.art = 'proof'
    where o.status = 'artwork_pending'
      and not exists (select 1 from production_jobs d where d.order_id = o.id and d.art in ('designing', 'changes')) group by o.id`,
};

const waitingOrders = async (kind: Kind) => (await getDb().execute<Row>(sql`
  with w as (${WAITING[kind]})
  select w.id, (extract(epoch from w.since) * 1000)::float8 as since, count(m.id)::int as tries, (extract(epoch from max(m.created_at)) * 1000)::float8 as last
  from w join orders o on o.id = w.id
  left join customer_messages m on m.order_id = w.id and m.channel = 'email' and m.event = ${kind} and m.created_at > w.since
  where coalesce(o.email, '') <> '' and (o.phone_verified is distinct from false or o.payment_status = 'paid')
  group by w.id, w.since`)).rows;

/** Orders where the customer has had their artwork or their answer to give since before this moment, the longest first. */
export const waitingForCustomer = async (before: number) => (await Promise.all((["approvalReminder", "artworkReminder"] as const).map(async kind =>
  (await getDb().execute<{ code: string; name: string; mobile: string; since: string }>(sql`
    with w as (${WAITING[kind]}) select o.code, o.contact_name as name, o.mobile, w.since from w join orders o on o.id = w.id
    where w.since < ${new Date(before).toISOString()}::timestamptz order by w.since`)).rows.map(r => ({ ...r, kind }))))).flat();

function isDue(kind: Kind, r: Row, now: number) {
  const waited = now - r.since;
  if (waited > TOO_OLD) return false;
  if (kind === "paymentFailed") return r.tries === 0 && waited >= FAILED_AFTER;
  return r.tries < MAX && (r.last ? now - r.last >= AGAIN : waited >= FIRST);
}

/** True for one server only: during a deploy two of them run for a moment. */
async function mine(kind: Kind, id: string) {
  try { await rateLimit(`reminder:${kind}:${id}`, 1, 3600); return true; } catch (err) {
    if (err instanceof AppError) return false;
    throw err;
  }
}

export async function sendReminders(now = new Date()) {
  const { emails, enabled, ready } = await getCustomerEmails({ fresh: false });
  if (!enabled || !ready) return;
  const hour = (now.getTime() - indiaDay(now).getTime()) / HOUR;
  const daytime = isWorkingDay(now, await getClosed()) && hour >= FROM_HOUR && hour < TO_HOUR;
  for (const kind of Object.keys(WAITING) as Kind[]) {
    if (!emails[kind].on || (kind !== "paymentFailed" && !daytime)) continue;
    for (const r of await waitingOrders(kind)) {
      if (isDue(kind, r, now.getTime()) && (await mine(kind, r.id))) await inTurn(() => mailCustomer(kind, r.id));
    }
  }
}
