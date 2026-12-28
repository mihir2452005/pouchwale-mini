import "server-only";
import { and, eq, like } from "drizzle-orm";
import { inr } from "@/lib/catalog";
import { mailCustomer } from "./customer-mail";
import { getDb, schema } from "./db";
import { afterInTurn } from "./in-turn";
import { tellCreditNeeded } from "./invoices";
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
    ]);
  });
}

/** Razorpay sent money back for an order or an extra payment: noted on the order, and the customer is told, once per refund. */
export async function refundSent(razorpayOrderId: string, refundId: string, amount: number) {
  const o = schema.orders, r = schema.paymentRequests, e = schema.orderEvents;
  const orderId = await getDb().transaction(async tx => {
    const [extra] = await tx.select({ orderId: r.orderId }).from(r).where(eq(r.razorpayOrderId, razorpayOrderId)).limit(1);
    const [order] = await tx.select({ id: o.id, status: o.status }).from(o).where(extra ? eq(o.id, extra.orderId) : eq(o.razorpayOrderId, razorpayOrderId)).for("update");
    if (!order) return null; // a sample kit, or not from this shop
    const note = `Refund ${refundId}`;
    // Razorpay can send the same event more than once
    const [told] = await tx.select({ id: e.id }).from(e).where(and(eq(e.orderId, order.id), like(e.note, `${note}:%`))).limit(1);
    if (told) return null;
    await tx.insert(e).values({ orderId: order.id, status: order.status, note: `${note}: ${inr(amount)} sent back to the customer` });
    return order.id;
  });
  if (!orderId) return;
  afterInTurn(() => mailCustomer("refunded", orderId, { amount: inr(amount) }));
  afterInTurn(() => tellCreditNeeded(orderId, `A refund of ${inr(amount)} went to the customer.`));
}
