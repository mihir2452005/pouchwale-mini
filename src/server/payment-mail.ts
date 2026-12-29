import "server-only";
import { and, eq, like, sql } from "drizzle-orm";
import { inr } from "@/lib/catalog";
import { mailCustomer } from "./customer-mail";
import { getDb, schema } from "./db";
import { afterInTurn } from "./in-turn";
import { tellCreditNeeded, tellExtraNotInvoiced } from "./invoices";
import { adminLink, extraPaidMail, tellTeam } from "./team-mail";

/** Emails about money after the order itself: an extra payment that came in, and a refund that went out. */

/** Call it with what markRequestPaid returned: that happens once per payment, so these emails do too. */
export async function announceExtraPaid(p: typeof schema.paymentRequests.$inferSelect & { withdrawn: boolean }) {
  if (p.withdrawn) return; // the team withdrew it: they are told to refund or keep it, and answer the customer themselves
  const link = await adminLink("/admin/orders");
  afterInTurn(async () => {
    const [order] = await getDb().select().from(schema.orders).where(eq(schema.orders.id, p.orderId)).limit(1);
    if (!order) return;
    await Promise.all([
      tellTeam("orders", extraPaidMail(order, p, link && `${link}/${order.code}`), order.id),
      mailCustomer("paymentReceived", order.id, { amount: inr(p.amount), reason: p.reason }),
      tellExtraNotInvoiced(order.id, p),
    ]);
  });
}

/**
 * Razorpay sent money back: `soFar` is everything sent back on that payment. Noted on the order, and the customer is told,
 * once per refund. An order refunded in full stops moving by itself, and the team is told. A sample kit keeps the amount.
 */
export async function refundSent(razorpayOrderId: string, refundId: string, amount: number, soFar: number) {
  const o = schema.orders, r = schema.paymentRequests, e = schema.orderEvents, l = schema.leads;
  const done = await getDb().transaction(async tx => {
    const [extra] = await tx.select({ id: r.id, orderId: r.orderId, forOrder: r.forOrder }).from(r).where(eq(r.razorpayOrderId, razorpayOrderId)).limit(1);
    const [order] = await tx.select().from(o).where(extra ? eq(o.id, extra.orderId) : eq(o.razorpayOrderId, razorpayOrderId)).for("update");
    if (!order) {
      await tx.update(l).set({ refunded: sql`greatest(${l.refunded}, ${soFar})`, updatedAt: new Date() }).where(eq(l.razorpayOrderId, razorpayOrderId));
      return null; // a sample kit, or not from this shop
    }
    const note = `Refund ${refundId}`;
    // Razorpay can send the same event more than once
    const [told] = await tx.select({ id: e.id }).from(e).where(and(eq(e.orderId, order.id), like(e.note, `${note}:%`))).limit(1);
    if (told) return null;
    await tx.insert(e).values({ orderId: order.id, status: order.status, note: `${note}: ${inr(amount)} sent back to the customer` });
    if (extra) await tx.update(r).set({ refunded: sql`greatest(${r.refunded}, ${soFar})`, updatedAt: new Date() }).where(eq(r.id, extra.id));
    if (extra && !extra.forOrder) return { order, full: false };
    const refunded = extra ? order.refunded + amount : Math.max(order.refunded, soFar);
    const full = refunded >= order.total;
    const stop = full && !["dispatched", "delivered", "cancelled"].includes(order.status);
    await tx.update(o).set({ refunded, updatedAt: new Date(), ...(stop && order.autoDispatchAt && !order.autoHeldAt && { autoHeldAt: new Date() }) }).where(eq(o.id, order.id));
    if (stop) await tx.insert(e).values({ orderId: order.id, status: order.status, note: "Refunded in full: this order does not go on by itself. Cancel it, unless you still want to send it" });
    return { order, full: stop };
  });
  if (!done) return;
  const { order, full } = done, orderId = order.id;
  if (full) {
    const link = await adminLink(`/admin/orders/${order.code}`);
    afterInTurn(() => tellTeam("orders", {
      subject: `Refunded in full: order ${order.code}, ${order.contactName}`,
      text: [`Order ${order.code} was refunded in full (${inr(order.total)}) and is not dispatched yet.`, "Cancel the order in the admin, unless you still want to make and send it.", ...(link ? [`Open the order: ${link}`] : [])].join("\n\n"),
    }, orderId));
  }
  afterInTurn(() => mailCustomer("refunded", orderId, { amount: inr(amount) }));
  afterInTurn(() => tellCreditNeeded(orderId, `A refund of ${inr(amount)} went to the customer.`));
}
