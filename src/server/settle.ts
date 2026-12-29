import "server-only";
import { announceKit, kitByRazorpayOrder, markKitPaid } from "./kit-payment";
import { mailOrderConfirmed } from "./customer-mail";
import { markRequestPaid } from "./customer";
import type { schema } from "./db";
import { log } from "./errors";
import { afterInTurn } from "./in-turn";
import { announceExtraPaid } from "./payment-mail";
import { alertPayment } from "./payment-alerts";
import { codeForRazorpayOrder, markOrderPaid, paidByAnother } from "./payments";
import { adminLink, tellTeamOrder } from "./team-mail";
import { notifyCustomer } from "./whatsapp";

/** The emails and messages of an order that was just paid. Call it with what markOrderPaid returned: that happens once per order. */
export async function announceOrderPaid(order: typeof schema.orders.$inferSelect) {
  const link = await adminLink(`/admin/orders/${order.code}`);
  // the team hears about an online order once it is paid
  afterInTurn(() => tellTeamOrder(order, link));
  // a cancelled order paid anyway: the team sorts it out (refund or reopen); no "order confirmed" to the customer
  if (order.status === "cancelled") return;
  afterInTurn(() => notifyCustomer("orderConfirmed", order.id));
  afterInTurn(() => mailOrderConfirmed(order.id));
}

/**
 * Razorpay says this payment is captured (its webhook, or our own question): marks what it was for as paid, once, and
 * sends its emails. It is an order's own payment, an extra payment the team asked for, or the shipping of a sample kit.
 */
export async function settlePayment(razorpayOrderId: string, paymentId: string, event: string) {
  const order = await markOrderPaid(razorpayOrderId, paymentId, "webhook");
  if (order) await announceOrderPaid(order);
  const request = order ? null : await markRequestPaid(razorpayOrderId, paymentId, "webhook");
  if (request) await (request.orderPaid ? announceOrderPaid(request.orderPaid) : announceExtraPaid(request));
  const kit = order || request ? null : await markKitPaid(razorpayOrderId, paymentId);
  if (kit) {
    const link = await adminLink("/admin/enquiries");
    afterInTurn(() => announceKit(kit, link));
  }
  const code = order?.code ?? request?.code ?? kit?.ref;
  if (code) return log("info", "razorpay: paid", { event, order: code, payment: paymentId });
  // Razorpay sends every payment of the account, other shops' and payment links' included: say which case this is
  const known = (await codeForRazorpayOrder(razorpayOrderId)) ?? (await kitByRazorpayOrder(razorpayOrderId))?.ref ?? null;
  if (known && (await paidByAnother(razorpayOrderId, paymentId))) alertPayment("twice", { razorpayOrderId, paymentId });
  log("info", known ? "razorpay: already paid" : "razorpay: payment is not from this shop", { event, order: known, razorpayOrder: razorpayOrderId, payment: paymentId });
}
