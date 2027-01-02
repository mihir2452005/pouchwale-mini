import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { AppError, log } from "./errors";
import { AUTO_CANCEL_NOTE } from "./housekeeping";
import { getPaymentConfig } from "./integrations";
import { paymentFor } from "./payments";
import { rateLimit } from "./rate-limit";
import { settlePayment } from "./settle";

/**
 * Payments nobody told us about: the customer's page closed and Razorpay's webhook never arrived. Run by the 5-minute
 * timer (src/server/pipeline.ts). Razorpay is asked about every payment that was started and not finished, and always
 * once more before an order is closed for not being paid.
 */

type Waiting = { rzp: string; amount: number };
const PER_RUN = 40;
/** the customer may still be in the payment window */
const FIRST_AFTER_MIN = 10;
const PENDING_HOURS = 48;

export async function findMissedPayments() {
  const cfg = await getPaymentConfig({ requireEnabled: false });
  if (!cfg) return;
  const { rows } = await getDb().execute<Waiting>(sql`
    select rzp, amount from (
      select razorpay_order_id as rzp, total as amount, updated_at from orders where payment_status in ('pending', 'failed') and status = 'placed'
      union all select razorpay_order_id, amount, updated_at from payment_requests where status = 'open'
      union all select razorpay_order_id, amount, updated_at from leads where payment_status = 'pending' and status = 'new'
    ) w where rzp is not null and amount > 0 and updated_at between now() - interval '3 days' and now() - make_interval(mins => ${FIRST_AFTER_MIN})
    order by updated_at desc limit 200`);
  let asked = 0;
  for (const w of rows) {
    if (asked >= PER_RUN) break;
    if (!(await turn(w.rzp))) continue; // asked in the last half hour
    asked++;
    const found = await paymentFor(cfg, w.rzp, w.amount);
    if (found && found !== "unknown") await settlePayment(w.rzp, found.paid, "asked Razorpay");
  }
}

async function turn(rzp: string) {
  try { await rateLimit(`rzp-ask:${rzp}`, 1, 1800); return true; } catch (err) {
    if (err instanceof AppError) return false;
    throw err;
  }
}

/**
 * Closes orders and sample kits whose payment was started and never finished. Not an order the team is working on: one
 * they reopened or changed less than 48 hours ago, or one with a payment request the customer can still pay (or paid).
 */
export async function closeUnpaid() {
  const db = getDb(), o = schema.orders, l = schema.leads;
  const cfg = await getPaymentConfig({ requireEnabled: false });
  /** Razorpay says nobody paid. When it doesn't answer, the order waits for the next run. */
  const unpaid = async (rzp: string | null, amount: number | null) => {
    if (!rzp || !amount || !cfg) return true;
    const found = await paymentFor(cfg, rzp, amount);
    if (found && found !== "unknown") await settlePayment(rzp, found.paid, "asked Razorpay");
    return found === null;
  };
  const orders = await db.execute<{ id: string; rzp: string | null; amount: number }>(sql`
    select o.id, o.razorpay_order_id as rzp, o.total as amount from orders o
    where o.payment_status in ('pending', 'failed') and o.status = 'placed' and o.placed_at < now() - make_interval(hours => ${PENDING_HOURS})
      and not exists (select 1 from order_events e where e.order_id = o.id and e.actor_id is not null and e.created_at > now() - make_interval(hours => ${PENDING_HOURS}))
      and not exists (select 1 from payment_requests r where r.order_id = o.id and r.status in ('open', 'paid'))
    order by o.placed_at limit ${PER_RUN}`);
  let closed = 0;
  for (const x of orders.rows) {
    if (!(await unpaid(x.rzp, x.amount))) continue;
    await db.transaction(async tx => {
      const [row] = await tx.update(o).set({ status: "cancelled", paymentStatus: "failed", updatedAt: new Date() })
        .where(and(eq(o.id, x.id), eq(o.status, "placed"), inArray(o.paymentStatus, ["pending", "failed"]))).returning({ id: o.id });
      if (!row) return;
      closed++;
      await tx.insert(schema.orderEvents).values({ orderId: row.id, status: "cancelled", note: AUTO_CANCEL_NOTE });
    });
  }
  const kits = await db.select({ id: l.id, rzp: l.razorpayOrderId, amount: l.amount }).from(l)
    .where(and(eq(l.paymentStatus, "pending"), eq(l.status, "new"), sql`${l.createdAt} < now() - make_interval(hours => ${PENDING_HOURS})`)).limit(PER_RUN);
  for (const k of kits) {
    if (await unpaid(k.rzp, k.amount)) await db.update(l).set({ status: "cancelled", updatedAt: new Date() }).where(and(eq(l.id, k.id), eq(l.paymentStatus, "pending")));
  }
  if (closed || kits.length) log("info", "closed for not being paid", { orders: closed, kits: kits.length });
}
