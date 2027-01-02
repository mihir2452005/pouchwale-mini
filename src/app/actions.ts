"use server";

import { z } from "zod";
import { shopAction } from "@/server/v1-client";
import { after } from "next/server";
import { isValidGstin } from "@/lib/gstin";
import { priceFor, ConfigSchema, orderShipping, withoutShipping, type Quote } from "@/lib/pricing";
import { DEFAULT_CONFIG } from "@/lib/catalog";
import { ORDER_CODE } from "@/lib/order-code";
import { createOrder, findOrderForPayment, findRecentSameOrder, linkVisitor, ordersOfAttempt, getOrderTracking, setRazorpayOrder, trackStep } from "@/server/store";
import { getPaymentConfig } from "@/server/integrations";
import { capturedPayment, checkoutSignatureOk, createRazorpayOrder, markOrderPaid, paymentFor } from "@/server/payments";
import { announceOrderPaid, settlePayment } from "@/server/settle";
import { alertPayment } from "@/server/payment-alerts";
import { clientInfo } from "@/server/auth";
import { rateLimit, visitorLimit } from "@/server/rate-limit";
import { limit } from "@/server/limits";
import { AppError, log } from "@/server/errors";
import { fieldMessage, message, ShopError, visitorMessage } from "@/server/messages";
import { hasDatabase } from "@/server/db";
import { demoOrdersAllowed, isPhoneProven, isPhoneVerified, limitUncheckedOrder } from "@/server/otp";
import { artworkPass } from "@/server/artwork";
import { adminLink, tellTeamOrder } from "@/server/team-mail";
import { notifyCustomer } from "@/server/whatsapp";
import { mailOrderConfirmed } from "@/server/customer-mail";
import { afterInTurn } from "@/server/in-turn";

/** Server Function: instant price for one configuration (prices from Admin → Prices). */
export async function getQuote(config: unknown): Promise<Quote> {
  const quote = await priceFor(config);
  // analytics: the visitor changed the design away from the default one
  const c = config as Record<string, unknown>;
  if (Object.keys(DEFAULT_CONFIG).some(k => c[k] !== DEFAULT_CONFIG[k as keyof typeof DEFAULT_CONFIG])) after(() => trackStep("configure"));
  return quote;
}

/** Server Function: price a whole cart (re-priced on the server, never trusted from the browser). */
export async function quoteCart(items: unknown) {
  const parsed = z.array(ConfigSchema).max(20).parse(items);
  // shipping is charged once per order (Admin → Prices: "Shipping per order"), so it sits on the cart, not on each line
  // a design whose size or quantity is no longer sold gets no price (null) instead of failing the whole cart
  const lines = await Promise.all(parsed.map(c => priceFor(c).then(withoutShipping, (err: unknown) => {
    if (err instanceof ShopError && err.key === "qtyGone") return null;
    throw err;
  })));
  const priced = lines.filter((l): l is Quote => l !== null);
  const sum = (k: keyof Quote) => priced.reduce((a, l) => a + (l[k] as number), 0);
  const shipping = priced.length ? await orderShipping() : 0;
  if (parsed.length > 0) after(() => trackStep("add_to_cart"));
  return { lines, subtotal: sum("subtotal"), gst: sum("gst"), shipping, total: sum("total") + shipping };
}

const CheckoutSchema = z.object({
  // the artwork file name the customer gave in the cart travels with its line, so the team sees it on the order
  items: z.array(ConfigSchema.extend({ artworkName: z.string().trim().max(200).optional() })).min(1).max(20),
  mobile: z.string().regex(/^[6-9]\d{9}$/),
  name: z.string().trim().min(2).max(160),
  address: z.string().trim().min(10).max(600),
  city: z.string().trim().min(2).max(120),
  pincode: z.string().regex(/^\d{6}$/),
  // optional: only checked when given
  gst: z.union([z.literal(""), z.string().refine(isValidGstin)]).optional(),
  // optional: where the order confirmation email goes
  email: z.union([z.literal(""), z.email().max(200)]).optional(),
  // the customer ticked all four boxes: colour, ±quantity, extras paid before dispatch, no refund on cancellation
  acks: z.object({ colour: z.literal(true), qty: z.literal(true), extras: z.literal(true), cancel: z.literal(true) }),
  // the "Send me order updates on WhatsApp" box (missing: the box is hidden, so yes)
  whatsapp: z.boolean().optional(),
  // signed proof that this mobile passed the OTP (required once OTP is switched on in the admin)
  otpProof: z.string().max(2000).optional(),
  // one try to order from this cart: a reload after paying finds the order it already made
  attempt: z.string().regex(/^[\w-]{8,64}$/).optional(),
  // the total on the customer's screen: if the price changed since, they see the new one before paying
  shownTotal: z.number().int().min(0).optional(),
});

/** Which message each checkout field shows when it is not right. */
const CHECKOUT_FIELDS = {
  mobile: "badMobile", name: "needName", email: "badEmail", address: "badAddress", city: "badCity", pincode: "badPincode", gst: "badGst", acks: "tickAll", items: "checkDetails",
} as const;

/**
 * Server Function behind "Pay". The order is validated and re-priced on the server, then:
 *  - payments switched off (Admin → Payments & OTP): saved as a demo order (no money taken), done;
 *  - payments on: saved with payment "pending", and a Razorpay order is created for its total. The browser then
 *    opens Razorpay's checkout and sends the result to confirmPayment. Nothing is marked paid here.
 */
async function placeOrderHere(input: unknown) {
  const result = CheckoutSchema.safeParse(input);
  // the wording of every message is in Admin → Website content → Error messages
  if (!result.success) return { ok: false as const, error: await fieldMessage(result.error.issues[0]?.path[0], CHECKOUT_FIELDS) };
  try {
    const { otpProof, ...data } = result.data;
    if (!hasDatabase()) {
      // No database and no bridge to v1: nothing can be saved. On the internet that is a misconfiguration
      // (BRIDGE_SECRET missing on the live site), so the customer gets an error, never a made-up order number.
      if (process.env.NODE_ENV === "production") {
        log("error", "placeOrder: no database and no bridge to v1; order refused (check LIVE_SOURCE_URL and BRIDGE_SECRET)");
        return { ok: false as const, error: await message("orderFailed") };
      }
      // a developer's computer without a database: a demo order, nothing saved, no money taken
      const quote = await quoteCart(data.items);
      const id = "ORD-" + Math.floor(100000 + Math.random() * 900000);
      return { ok: true as const, mode: "demo" as const, id, total: quote.total, placedAt: new Date().toISOString() };
    }
    // the browser shows the OTP box again for this number (reverify)
    if (!(await isPhoneVerified(data.mobile, otpProof))) return { ok: false as const, error: await message("verifyAgain"), reverify: true as const };
    const { ip } = await clientInfo();
    await visitorLimit(`order:${ip}`, limit("ORDERS_PER_VISITOR"), limit("ORDERS_VISITOR_MINUTES") * 60);
    // a demo phone check proves nothing: such orders are few, get no WhatsApp and can't rename a customer
    const phoneChecked = await isPhoneProven(data.mobile, otpProof);
    const pay = await getPaymentConfig();
    const tries = pay ? await ordersOfAttempt(data) : [];
    // the same order again within 10 minutes (a retry after a slow answer): the first one, not a second
    const again = await findRecentSameOrder(data, pay ? "pending" : "demo_unpaid");
    // already paid (the page was reloaded after paying, before this device heard back): show that order, never charge twice
    let paidAlready = pay ? tries.find(o => o.paymentStatus === "paid") ?? null : null;
    // this try has a payment nobody told us the end of: ask Razorpay before opening a second one
    for (const o of pay && !paidAlready ? tries : []) {
      if (paidAlready || !o.razorpayOrderId) continue;
      const found = await paymentFor(pay!, o.razorpayOrderId, o.total);
      if (!found || found === "unknown") continue;
      await settlePayment(o.razorpayOrderId, found.paid, "asked Razorpay");
      paidAlready = o;
    }
    if (pay && !again && !paidAlready) paidAlready = await findRecentSameOrder(data, "paid");
    if (paidAlready) {
      return { ok: true as const, mode: "paid" as const, id: paidAlready.code, total: paidAlready.total, placedAt: paidAlready.placedAt.toISOString(),
        ...(phoneChecked ? { artworkPass: artworkPass(paidAlready.code, paidAlready.mobile) } : {}) };
    }
    if (!pay && again) {
      // a repeat of an order whose mobile was never checked may come from someone else: no artwork pass for it
      return { ok: true as const, mode: "demo" as const, id: again.code, total: again.total, placedAt: again.placedAt.toISOString(), ...(phoneChecked ? { artworkPass: artworkPass(again.code, again.mobile) } : {}) };
    }
    if (pay && again?.razorpayOrderId) {
      return {
        ok: true as const, mode: "razorpay" as const, id: again.code, total: again.total, placedAt: again.placedAt.toISOString(),
        razorpay: { keyId: pay.keyId, orderId: again.razorpayOrderId, amount: again.total, currency: "INR" },
      };
    }
    if (!pay) {
      // payments switched off: an unpaid demo order, only where demo orders are allowed (never on the live shop)
      if (!demoOrdersAllowed()) {
        log("error", "placeOrder: payments are switched off on the live shop; order refused (switch them on, or set ALLOW_DEMO_ORDERS=true)");
        alertPayment("off");
        return { ok: false as const, error: await message("orderFailed") };
      }
      if (!phoneChecked) await limitUncheckedOrder(ip, data.mobile);
      const order = await createOrder(data, "demo_unpaid", phoneChecked);
      const link = await adminLink(`/admin/orders/${order.code}`);
      after(async () => { await linkVisitor(data.mobile); await trackStep("order_placed"); });
      afterInTurn(() => tellTeamOrder(order, link));
      afterInTurn(() => notifyCustomer("orderConfirmed", order.id));
      afterInTurn(() => mailOrderConfirmed(order.id));
      return { ok: true as const, mode: "demo" as const, id: order.code, total: order.total, placedAt: order.placedAt.toISOString(), artworkPass: artworkPass(order.code, order.mobile) };
    }
    if (!phoneChecked) await limitUncheckedOrder(ip, data.mobile);
    const order = await createOrder(data, "pending", phoneChecked);
    after(() => linkVisitor(data.mobile));
    const rzpOrderId = await createRazorpayOrder(pay, { amountPaise: order.total, receipt: order.code, notes: { order: order.code } })
      .catch(async err => { await setRazorpayOrder(order.id, null); throw err; });
    if (!rzpOrderId) {
      await setRazorpayOrder(order.id, null);
      return { ok: false as const, error: await message("payStartFailed") };
    }
    await setRazorpayOrder(order.id, rzpOrderId);
    return {
      ok: true as const, mode: "razorpay" as const, id: order.code, total: order.total, placedAt: order.placedAt.toISOString(),
      razorpay: { keyId: pay.keyId, orderId: rzpOrderId, amount: order.total, currency: "INR" },
    };
  } catch (err) {
    if (!(err instanceof AppError)) log("error", "placeOrder failed", { err: String(err) });
    // repriced: the browser asks for the new total and shows it before the customer pays
    return { ok: false as const, error: await visitorMessage(err, "orderFailed"), ...(err instanceof ShopError && err.key === "priceChanged" && { repriced: true as const }) };
  }
}

const ConfirmSchema = z.object({
  code: z.string().regex(ORDER_CODE),
  mobile: z.string().regex(/^[6-9]\d{9}$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});

/**
 * Server Function: Razorpay's checkout said the payment went through. Checked against OUR saved Razorpay order id
 * with the Key Secret; only then is the order marked paid. (The webhook does the same if the browser never gets here.)
 */
async function confirmPaymentHere(input: unknown) {
  const parsed = ConfirmSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: await message("payCheckFailed") };
  const v = parsed.data;
  try {
    const { ip } = await clientInfo();
    await rateLimit(`pay-confirm:${ip}`, limit("PAY_PER_VISITOR"), 600);
    const [pay, order] = await Promise.all([getPaymentConfig({ requireEnabled: false }), findOrderForPayment(v.code, v.mobile)]);
    if (!pay || !order?.razorpayOrderId || order.razorpayOrderId !== v.razorpay_order_id
      || !checkoutSignatureOk(pay.keySecret, order.razorpayOrderId, v.razorpay_payment_id, v.razorpay_signature)) {
      log("warn", "payment confirmation rejected", { code: v.code, paymentId: v.razorpay_payment_id });
      if (pay && order?.razorpayOrderId === v.razorpay_order_id) alertPayment("rejected", { razorpayOrderId: v.razorpay_order_id, paymentId: v.razorpay_payment_id });
      return { ok: false as const, error: await message("payRejected", { id: v.code }) };
    }
    // the signature proves an authorized payment; Razorpay itself must say it is ours, the right amount, and captured
    const money = order.paymentStatus === "paid" ? "captured" : await capturedPayment(pay, v.razorpay_payment_id, order.razorpayOrderId, order.total);
    if (money === "mismatch") return { ok: false as const, error: await message("payRejected", { id: v.code }) };
    if (money === "unknown") return { ok: false as const, error: await message("payUpdateFailed", { id: v.code }), paidPending: true as const };
    const changed = await markOrderPaid(order.razorpayOrderId, v.razorpay_payment_id, "checkout");
    if (changed) {
      // the webhook sends the emails instead if it gets there first
      after(() => trackStep("order_placed"));
      await announceOrderPaid(changed);
    }
    // a pass for this browser to send the artwork from the thank-you screen without signing in
    return { ok: true as const, id: order.code, total: order.total, placedAt: order.placedAt.toISOString(), artworkPass: artworkPass(order.code, order.mobile) };
  } catch (err) {
    log("error", "confirmPayment failed", { err: String(err), code: v.code });
    alertPayment("unconfirmed", { razorpayOrderId: v.razorpay_order_id, paymentId: v.razorpay_payment_id, reason: "Our site had a problem while checking the payment" });
    // Razorpay took the money; only our update failed (the webhook finishes it): the browser treats the order as placed
    return { ok: false as const, error: await message("payUpdateFailed", { id: v.code }), paidPending: true as const };
  }
}

const TrackSchema = z.object({ code: z.string().regex(ORDER_CODE), mobile: z.string().regex(/^[6-9]\d{9}$/) });

/** Server Function: live status of one order for the shop's tracker (order number + the mobile it was placed with). */
async function trackOrderHere(input: unknown) {
  const parsed = TrackSchema.safeParse(input);
  if (!parsed.success) return null;
  try {
    const { ip } = await clientInfo();
    await rateLimit(`track:${ip}`, limit("TRACK_PER_VISITOR"), 600);
    return await getOrderTracking(parsed.data.code, parsed.data.mobile);
  } catch (err) {
    if (!(err instanceof AppError)) log("error", "trackOrder failed", { err: String(err) });
    return null; // the card keeps showing what it knows; tracking is not worth an error screen
  }
}

export async function placeOrder(input: unknown) {
  return shopAction("placeOrder", [input], placeOrderHere, async () => ({ ok: false as const, error: await message("orderFailed") }));
}

export async function confirmPayment(input: unknown) {
  return shopAction("confirmPayment", [input], confirmPaymentHere, async () => ({ ok: false as const, error: await message("payUpdateFailed", { id: String((input as { code?: unknown } | null)?.code ?? "") }), paidPending: true as const }));
}

export async function trackOrder(input: unknown) {
  return shopAction("trackOrder", [input], trackOrderHere, async () => (null));
}
