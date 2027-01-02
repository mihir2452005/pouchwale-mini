import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { getDb, schema } from "./db";
import { log } from "./errors";
import { AUTO_CANCEL_NOTE } from "./housekeeping";
import { ShopError } from "./messages";
import { alertPayment, problemOf } from "./payment-alerts";

/**
 * Razorpay Standard Checkout.
 *  1. placeOrder saves the order as payment "pending" and creates a Razorpay order for its total (createRazorpayOrder).
 *  2. The browser opens Razorpay's checkout with that Razorpay order id.
 *  3. The order becomes "paid" only after OUR server checks a signature made with our secret:
 *     the checkout's reply (confirmPayment → checkoutSignatureOk) or Razorpay's webhook (webhookSignatureOk).
 *     Either one is enough; both arriving is fine (markOrderPaid only acts once).
 *     A reply whose signature is not right is not refused at once: Razorpay itself is asked (checkPayment).
 */

const API = "https://api.razorpay.com/v1";

function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, "utf8"), y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Null when Razorpay did not make it (the team is emailed why). Throws a message for the customer when the amount is over Razorpay's limit. */
export async function createRazorpayOrder(cfg: { keyId: string; keySecret: string }, o: { amountPaise: number; receipt: string; notes: Record<string, string> }) {
  const res = await fetch(`${API}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}` },
    body: JSON.stringify({ amount: o.amountPaise, currency: "INR", receipt: o.receipt.slice(0, 40), notes: o.notes }),
    signal: AbortSignal.timeout(15_000),
  }).catch(err => {
    log("error", "razorpay order create: no answer", { err: String(err) });
    alertPayment("connection", { code: o.receipt, reason: `No answer from Razorpay (${String((err as Error).message ?? err)})` });
    return null;
  });
  if (!res) return null;
  const body = await res.json().catch(() => null) as { id?: string; error?: { description?: string } } | null;
  if (!res.ok || !body?.id?.startsWith("order_")) {
    log("error", "razorpay order create failed", { httpStatus: res.status, message: body?.error?.description });
    alertPayment(problemOf(res.status), { code: o.receipt, reason: body?.error?.description ?? `Razorpay answered ${res.status}` });
    if (/exceeds?\b.*\bmaximum/i.test(body?.error?.description ?? "")) throw new ShopError("payTooBig");
    return null;
  }
  return body.id;
}

/**
 * Asks Razorpay about a payment before we call it paid. The checkout signature only proves the payment was
 * authorized; this checks it belongs to our Razorpay order, is for the exact amount in INR, and has been captured
 * (an authorized payment is captured here, so money is never left uncaptured and refunded by Razorpay later).
 *  - "captured": the money is ours
 *  - "mismatch": not our order or not the right amount: refuse it
 *  - "unknown": Razorpay didn't answer or the payment isn't captured yet: leave the order pending, the webhook finishes it
 * `signed: false` when nothing but the browser says there is a payment: one Razorpay doesn't know, or that did not go through, is then a "mismatch".
 */
export async function capturedPayment(cfg: { keyId: string; keySecret: string }, paymentId: string, razorpayOrderId: string, amountPaise: number, { signed = true } = {}) {
  const auth = `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`;
  type P = { id?: string; order_id?: string; amount?: number; currency?: string; status?: string };
  const unknown = (reason: string) => { alertPayment("unconfirmed", { razorpayOrderId, paymentId, reason }); return "unknown" as const; };
  try {
    const res = await fetch(`${API}/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: auth }, signal: AbortSignal.timeout(15_000) });
    if (!signed && (res.status === 400 || res.status === 404)) return "mismatch" as const;
    if (!res.ok) { log("warn", "razorpay payment fetch failed", { httpStatus: res.status, paymentId }); return unknown(`Razorpay answered ${res.status} when asked about the payment`); }
    let p = await res.json() as P;
    if (p.order_id !== razorpayOrderId || p.amount !== amountPaise || p.currency !== "INR") {
      log("error", "razorpay payment does not match the order", { paymentId, razorpayOrderId });
      alertPayment("mismatch", { razorpayOrderId, paymentId, reason: `Razorpay says ${((p.amount ?? 0) / 100).toLocaleString("en-IN")} ${p.currency ?? ""}, the order is ${(amountPaise / 100).toLocaleString("en-IN")} INR` });
      return "mismatch" as const;
    }
    if (p.status === "authorized") {
      const cap = await fetch(`${API}/payments/${encodeURIComponent(paymentId)}/capture`, {
        method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: amountPaise, currency: "INR" }), signal: AbortSignal.timeout(15_000),
      });
      if (cap.ok) p = await cap.json() as P;
      else {
        // Razorpay may have captured it itself a moment earlier (auto-capture): ask again rather than give up
        const again = await fetch(`${API}/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: auth }, signal: AbortSignal.timeout(15_000) });
        if (again.ok) p = await again.json() as P;
      }
    }
    if (!signed && p.status !== "captured" && p.status !== "authorized") return "mismatch" as const;
    return p.status === "captured" ? "captured" as const : unknown(`The payment is "${p.status}" at Razorpay, not captured`);
  } catch (err) {
    log("warn", "razorpay payment check failed", { paymentId, err: String(err) });
    return unknown(`No answer from Razorpay (${String((err as Error).message ?? err)})`);
  }
}

/**
 * Asks Razorpay whether a Razorpay order was paid, for when neither the browser nor the webhook told us.
 * The payment id when the money is ours; null when nobody paid; "unknown" when Razorpay doesn't say.
 */
export async function paymentFor(cfg: { keyId: string; keySecret: string }, razorpayOrderId: string, amountPaise: number): Promise<{ paid: string } | null | "unknown"> {
  try {
    const res = await fetch(`${API}/orders/${encodeURIComponent(razorpayOrderId)}/payments`, {
      headers: { Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}` }, signal: AbortSignal.timeout(15_000),
    });
    // made with other keys (test keys before going live): it can't be paid any more
    if (res.status === 400 || res.status === 404) return null;
    if (!res.ok) return "unknown";
    const items = ((await res.json()) as { items?: { id?: string; status?: string }[] }).items ?? [];
    const p = items.find(x => x.status === "captured") ?? items.find(x => x.status === "authorized");
    if (!p?.id) return null;
    const money = await capturedPayment(cfg, p.id, razorpayOrderId, amountPaise);
    return money === "captured" ? { paid: p.id } : "unknown";
  } catch (err) {
    log("warn", "razorpay order check failed", { razorpayOrderId, err: String(err) });
    return "unknown";
  }
}

/** Why a payment failed, in Razorpay's words. Null when it did not fail, is not for this Razorpay order, or Razorpay doesn't answer. */
export async function failedReason(cfg: { keyId: string; keySecret: string }, paymentId: string, razorpayOrderId: string) {
  const res = await fetch(`${API}/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}` }, signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const p = res?.ok ? await res.json().catch(() => null) as { order_id?: string; status?: string; error_description?: string } | null : null;
  return p?.status === "failed" && p.order_id === razorpayOrderId ? p.error_description ?? "" : null;
}

/** Checkout reply: HMAC-SHA256(our Razorpay order id + "|" + payment id) with the Key Secret. */
export function checkoutSignatureOk(keySecret: string, razorpayOrderId: string, paymentId: string, signature: string) {
  const want = createHmac("sha256", keySecret).update(`${razorpayOrderId}|${paymentId}`).digest("hex");
  return safeEqualHex(want, signature);
}

/**
 * The browser says something of ours was paid: is it? `due` is our own record of it, never what the browser sent.
 * Razorpay signs its reply with the account's newest Key Secret. If another one is saved in the admin the signature
 * is wrong although the customer paid, so then Razorpay's own answer about the payment decides.
 */
export async function checkPayment(cfg: { keyId: string; keySecret: string },
  due: { ref: string; razorpayOrderId: string; amount: number; paid: boolean; paymentId: string | null },
  reply: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) {
  const id = reply.razorpay_payment_id;
  const refuse = (why: string) => {
    log("warn", "payment confirmation rejected", { ref: due.ref, paymentId: id, why });
    return "mismatch" as const;
  };
  if (reply.razorpay_order_id !== due.razorpayOrderId) return refuse("another Razorpay order");
  const signed = checkoutSignatureOk(cfg.keySecret, due.razorpayOrderId, id, reply.razorpay_signature);
  if (!signed) log("warn", "payment signature is not right: asking Razorpay (enter the newest Key Secret in Admin → Payments, OTP & email)", { ref: due.ref, paymentId: id });
  // already paid, and proven by the signature or by being the very payment the webhook told us about
  if (due.paid && (signed || due.paymentId === id)) return "captured" as const;
  const money = await capturedPayment(cfg, id, due.razorpayOrderId, due.amount, { signed });
  if (money === "mismatch" && !signed) {
    alertPayment("rejected", { razorpayOrderId: due.razorpayOrderId, paymentId: id });
    return refuse("signature, and Razorpay does not confirm it");
  }
  return money;
}

/** Webhook: HMAC-SHA256 of the raw request body with the Webhook Secret, sent as X-Razorpay-Signature. */
export function webhookSignatureOk(webhookSecret: string, rawBody: string, signature: string | null) {
  if (!signature) return false;
  return safeEqualHex(createHmac("sha256", webhookSecret).update(rawBody).digest("hex"), signature);
}

/** Marks the order paid (once). Returns the order if this call changed it, null if it was already paid or unknown. */
export async function markOrderPaid(razorpayOrderId: string, paymentId: string, via: "checkout" | "webhook") {
  const paid = await getDb().transaction(async tx => {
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
  if (paid?.status === "cancelled") alertPayment("late", { razorpayOrderId, paymentId, reason: "The order was cancelled by the team" });
  return paid;
}

/** What is still to be paid on a Razorpay order of ours (an order, an extra payment or a sample kit), or null: what a payment.authorized webhook captures. */
export async function dueFor(razorpayOrderId: string) {
  const db = getDb(), o = schema.orders, r = schema.paymentRequests, l = schema.leads;
  const [order] = await db.select({ due: o.total }).from(o).where(and(eq(o.razorpayOrderId, razorpayOrderId), ne(o.paymentStatus, "paid"))).limit(1);
  if (order) return order.due;
  const [extra] = await db.select({ due: r.amount }).from(r).where(and(eq(r.razorpayOrderId, razorpayOrderId), ne(r.status, "paid"))).limit(1);
  if (extra) return extra.due;
  const [kit] = await db.select({ due: l.amount }).from(l).where(and(eq(l.razorpayOrderId, razorpayOrderId), ne(l.paymentStatus, "paid"))).limit(1);
  return kit?.due ?? null;
}

/** The order or extra payment a Razorpay order id belongs to, paid or not; null when this shop never made it. */
export async function codeForRazorpayOrder(razorpayOrderId: string) {
  const [o] = await getDb().select({ code: schema.orders.code }).from(schema.orders).where(eq(schema.orders.razorpayOrderId, razorpayOrderId)).limit(1);
  if (o) return o.code;
  const r = schema.paymentRequests;
  const [q] = await getDb().select({ code: r.code }).from(r).where(eq(r.razorpayOrderId, razorpayOrderId)).limit(1);
  return q?.code ?? null;
}

/** The order is paid, but not with this payment: the customer paid twice. */
export async function paidByAnother(razorpayOrderId: string, paymentId: string) {
  const o = schema.orders;
  const [row] = await getDb().select({ by: o.razorpayPaymentId }).from(o).where(and(eq(o.razorpayOrderId, razorpayOrderId), eq(o.paymentStatus, "paid"))).limit(1);
  return !!row?.by && row.by !== paymentId;
}

/** A payment attempt failed. The customer can still retry on the same Razorpay order, so a later success wins. */
export async function markOrderFailed(razorpayOrderId: string, paymentId: string, reason: string) {
  const [order] = await getDb().update(schema.orders).set({ paymentStatus: "failed", updatedAt: new Date() })
    .where(and(eq(schema.orders.razorpayOrderId, razorpayOrderId), eq(schema.orders.paymentStatus, "pending")))
    .returning({ id: schema.orders.id, status: schema.orders.status });
  if (order) await getDb().insert(schema.orderEvents).values({ orderId: order.id, status: order.status, note: `Payment failed: Razorpay ${paymentId}${reason ? ` (${reason.slice(0, 200)})` : ""}` });
}
