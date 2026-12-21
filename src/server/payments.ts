import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { log } from "./errors";
import { AUTO_CANCEL_NOTE } from "./housekeeping";

/**
 * Razorpay Standard Checkout.
 *  1. placeOrder saves the order as payment "pending" and creates a Razorpay order for its total (createRazorpayOrder).
 *  2. The browser opens Razorpay's checkout with that Razorpay order id.
 *  3. The order becomes "paid" only after OUR server checks a signature made with our secret:
 *     the checkout's reply (confirmPayment → checkoutSignatureOk) or Razorpay's webhook (webhookSignatureOk).
 *     Either one is enough; both arriving is fine (markOrderPaid only acts once).
 */

const API = "https://api.razorpay.com/v1";

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function createRazorpayOrder(cfg: { keyId: string; keySecret: string }, o: { amountPaise: number; receipt: string; notes: Record<string, string> }) {
  const res = await fetch(`${API}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}` },
    body: JSON.stringify({ amount: o.amountPaise, currency: "INR", receipt: o.receipt.slice(0, 40), notes: o.notes }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null) as { id?: string; error?: { description?: string } } | null;
  if (!res.ok || !body?.id?.startsWith("order_")) {
    log("error", "razorpay order create failed", { httpStatus: res.status, message: body?.error?.description });
    return null;
  }
  return body.id;
}

/** Checkout reply: HMAC-SHA256(our Razorpay order id + "|" + payment id) with the Key Secret. */
export function checkoutSignatureOk(keySecret: string, razorpayOrderId: string, paymentId: string, signature: string) {
  const want = createHmac("sha256", keySecret).update(`${razorpayOrderId}|${paymentId}`).digest("hex");
  return safeEqualHex(want, signature);
}

/** Webhook: HMAC-SHA256 of the raw request body with the Webhook Secret, sent as X-Razorpay-Signature. */
export function webhookSignatureOk(webhookSecret: string, rawBody: string, signature: string | null) {
  if (!signature) return false;
  return safeEqualHex(createHmac("sha256", webhookSecret).update(rawBody).digest("hex"), signature);
}

/** Marks the order paid (once). Returns the order if this call changed it, null if it was already paid or unknown. */
export async function markOrderPaid(razorpayOrderId: string, paymentId: string, via: "checkout" | "webhook") {
  return getDb().transaction(async tx => {
    const [order] = await tx.update(schema.orders)
      .set({ paymentStatus: "paid", razorpayPaymentId: paymentId, paidAt: sql`now()`, updatedAt: new Date() })
      .where(and(eq(schema.orders.razorpayOrderId, razorpayOrderId), ne(schema.orders.paymentStatus, "paid")))
      .returning();
    if (!order) return null;
    const paidNote = `Payment received: Razorpay ${paymentId} (confirmed by ${via})`;
    if (order.status === "cancelled") {
      // closed by housekeeping for not being paid in time, then paid after all: open it again
      const [last] = await tx.select({ note: schema.orderEvents.note }).from(schema.orderEvents)
        .where(and(eq(schema.orderEvents.orderId, order.id), eq(schema.orderEvents.status, "cancelled")))
        .orderBy(desc(schema.orderEvents.createdAt)).limit(1);
      if (last?.note === AUTO_CANCEL_NOTE) {
        const [reopened] = await tx.update(schema.orders).set({ status: "placed", updatedAt: new Date() }).where(eq(schema.orders.id, order.id)).returning();
        await tx.insert(schema.orderEvents).values({ orderId: order.id, status: "placed", note: `${paidNote}, after it was closed for not being paid: opened again` });
        return reopened;
      }
      // cancelled by the team: the money still came in, so say so loudly in the history
      await tx.insert(schema.orderEvents).values({ orderId: order.id, status: order.status, note: `${paidNote}, but this order is cancelled: check it, then refund or reopen` });
      return order;
    }
    await tx.insert(schema.orderEvents).values({ orderId: order.id, status: order.status, note: paidNote });
    return order;
  });
}

/** A payment attempt failed. The customer can still retry on the same Razorpay order, so a later success wins. */
export async function markOrderFailed(razorpayOrderId: string, paymentId: string, reason: string) {
  const [order] = await getDb().update(schema.orders).set({ paymentStatus: "failed", updatedAt: new Date() })
    .where(and(eq(schema.orders.razorpayOrderId, razorpayOrderId), eq(schema.orders.paymentStatus, "pending")))
    .returning({ id: schema.orders.id, status: schema.orders.status });
  if (order) await getDb().insert(schema.orderEvents).values({ orderId: order.id, status: order.status, note: `Payment failed: Razorpay ${paymentId}${reason ? ` (${reason.slice(0, 200)})` : ""}` });
}
