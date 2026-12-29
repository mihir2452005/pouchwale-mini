import { connection } from "next/server";
import { getPaymentConfig } from "@/server/integrations";
import { capturedPayment, codeForRazorpayOrder, markOrderFailed, markOrderPaid, unpaidOrderFor, webhookSignatureOk } from "@/server/payments";
import { markRequestPaid } from "@/server/customer";
import { announceKit, kitByRazorpayOrder, markKitPaid } from "@/server/kit-payment";
import { announceExtraPaid, refundSent } from "@/server/payment-mail";
import { alertPayment } from "@/server/payment-alerts";
import { json, readUpTo, route } from "@/server/http";
import { log } from "@/server/errors";
import { adminLink, tellTeamOrder } from "@/server/team-mail";
import { notifyCustomer } from "@/server/whatsapp";
import { mailOrderConfirmed } from "@/server/customer-mail";
import { afterInTurn } from "@/server/in-turn";

type PaymentEntity = { id?: string; order_id?: string; error_description?: string };
type Event = {
  event?: string;
  payload?: {
    payment?: { entity?: PaymentEntity };
    refund?: { entity?: { id?: string; amount?: number } };
    dispute?: { entity?: { id?: string; amount?: number; reason_code?: string; respond_by?: number } };
  };
};

/**
 * POST /api/v1/payments/razorpay/webhook — set this URL in Razorpay → Account & Settings → Webhooks
 * (events: payment.authorized, payment.captured, order.paid, payment.failed, refund.processed for the customer's refund email, and for the team's emails refund.failed, payment.dispute.created). Every call must carry X-Razorpay-Signature, an HMAC of the
 * raw body with the Webhook Secret saved in Admin → Payments & OTP; anything else is refused.
 * Razorpay may send an event twice or out of order: marking paid only happens once, and a failure never undoes "paid".
 */
export const POST = route(async req => {
  await connection();
  const raw = (await readUpTo(req, 1024 * 1024, "Message too big.")).toString("utf8"); // the signature is over these exact bytes: read before any parsing
  const cfg = await getPaymentConfig({ requireEnabled: false });
  const signature = req.headers.get("x-razorpay-signature"); // calls without one are not from Razorpay: nobody is emailed
  if (cfg?.enabled && !cfg.webhookSecret && signature) alertPayment("webhook", { reason: "No Webhook Secret is saved in the admin" });
  if (!cfg?.webhookSecret) return json({ error: { code: "not_configured", message: "Payments are not set up." } }, { status: 503 });
  if (!webhookSignatureOk(cfg.webhookSecret, raw, signature)) {
    log("warn", "razorpay webhook: bad signature");
    if (cfg.enabled && signature) alertPayment("webhook", { reason: "A message arrived with a signature that does not match our Webhook Secret" });
    return json({ error: { code: "bad_signature", message: "Signature check failed." } }, { status: 400 });
  }

  let evt: Event;
  try { evt = JSON.parse(raw); } catch { return json({ error: { code: "bad_json", message: "Body is not JSON." } }, { status: 400 }); }
  const p = evt.payload?.payment?.entity;
  if (p?.id && p.order_id && evt.event === "payment.authorized") {
    // authorized but not captured (the checkout tab closed before confirmPayment ran, and the account captures by
    // hand): capture it here, for the exact amount of our order, so the money is not refunded by Razorpay later
    const unpaid = await unpaidOrderFor(p.order_id);
    const kit = unpaid ? null : await kitByRazorpayOrder(p.order_id);
    const due = unpaid?.total ?? (kit?.paymentStatus !== "paid" ? kit?.amount : null);
    if (due && (await capturedPayment(cfg, p.id, p.order_id, due)) === "captured") evt.event = "payment.captured";
  }
  if (p?.id && p.order_id) {
    if (evt.event === "payment.captured" || evt.event === "order.paid") {
      // an order's own payment, or an extra payment an admin asked for (Your orders → Pay)
      const order = await markOrderPaid(p.order_id, p.id, "webhook");
      if (order) {
        const link = await adminLink(`/admin/orders/${order.code}`);
        afterInTurn(() => tellTeamOrder(order, link));
        if (order.status !== "cancelled") {
          afterInTurn(() => notifyCustomer("orderConfirmed", order.id));
          afterInTurn(() => mailOrderConfirmed(order.id));
        }
      }
      const request = order ? null : await markRequestPaid(p.order_id, p.id, "webhook");
      if (request) await announceExtraPaid(request);
      // or the shipping of a sample kit
      const kit = order || request ? null : await markKitPaid(p.order_id, p.id);
      if (kit) {
        const link = await adminLink("/admin/enquiries");
        afterInTurn(() => announceKit(kit, link));
      }
      const code = order?.code ?? request?.code ?? kit?.ref;
      if (code) log("info", "razorpay webhook: paid", { event: evt.event, order: code, payment: p.id });
      else {
        // Razorpay sends every payment of the account, other shops' and payment links' included: say which case this is
        const known = (await codeForRazorpayOrder(p.order_id)) ?? (await kitByRazorpayOrder(p.order_id))?.ref ?? null;
        log("info", known ? "razorpay webhook: already paid" : "razorpay webhook: payment is not from this shop", { event: evt.event, order: known, razorpayOrder: p.order_id, payment: p.id });
      }
    } else if (evt.event === "payment.failed") {
      await markOrderFailed(p.order_id, p.id, p.error_description ?? "");
      alertPayment("failed", { razorpayOrderId: p.order_id, paymentId: p.id, reason: p.error_description });
    } else if (evt.event === "refund.processed") {
      const r = evt.payload?.refund?.entity;
      if (r?.id && r.amount) await refundSent(p.order_id, r.id, r.amount);
    } else if (evt.event === "refund.failed") {
      alertPayment("refund", { razorpayOrderId: p.order_id, paymentId: p.id, amount: evt.payload?.refund?.entity?.amount, reason: `Refund ${evt.payload?.refund?.entity?.id ?? ""} did not go through` });
    } else if (evt.event === "payment.dispute.created") {
      const d = evt.payload?.dispute?.entity;
      const by = d?.respond_by ? `, answer by ${new Date(d.respond_by * 1000).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium" })}` : "";
      alertPayment("dispute", { razorpayOrderId: p.order_id, paymentId: p.id, amount: d?.amount, reason: `${(d?.reason_code ?? "No reason given").replaceAll("_", " ")}${by}` });
    }
  }
  return json({ ok: true }); // answer fast (Razorpay retries anything that isn't 2xx within 5 seconds)
});
