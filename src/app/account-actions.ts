"use server";

import { z } from "zod";
import { shopAction } from "@/server/v1-client";
import { bridged } from "@/server/bridge";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { clientInfo } from "@/server/auth";
import { forgetVisitor, linkVisitor } from "@/server/store";
import { AppError, log } from "@/server/errors";
import { rateLimit, visitorLimit } from "@/server/rate-limit";
import { limit } from "@/server/limits";
import { sha256 } from "@/server/crypto";
import { hasDatabase, getDb, schema } from "@/server/db";
import { and, eq, isNull } from "drizzle-orm";
import { getPaymentConfig } from "@/server/integrations";
import { alertPayment } from "@/server/payment-alerts";
import { mobileFromLoginProof, shopOtpConfig } from "@/server/otp";
import { capturedPayment, checkoutSignatureOk, createRazorpayOrder } from "@/server/payments";
import { CUSTOMER_COOKIE, endCustomerSession, findRequestForCustomer, getCustomerMobile, markRequestPaid, savedDetailsOf, setDeliveryAddress, startCustomerSession, type SavedDetails } from "@/server/customer";
import { announceExtraPaid } from "@/server/payment-mail";
import { announceOrderPaid } from "@/server/settle";
import { customerPdf } from "@/server/invoices";
import { fieldMessage, message, visitorMessage } from "@/server/messages";
import { mailAddressChanged } from "@/server/customer-mail";
import { addressMail, adminLink, tellTeam } from "@/server/team-mail";
import { tickedFor } from "@/server/team-people";
import { tellDispatchAddress } from "@/server/team-steps";

/**
 * Server Functions behind "Your orders" (the person button). Sign-in is by mobile number and OTP only; every other
 * call works only for the signed-in mobile and only on that mobile's own orders.
 */

const Mobile = z.string().regex(/^[6-9]\d{9}$/);

/** Signs in with a mobile the customer just verified by OTP. */
async function customerLoginHere(mobile: unknown, proof: unknown) {
  try {
    if (!hasDatabase()) return { ok: false as const, error: await message("loginOff") };
    const m = Mobile.parse(mobile);
    const { ip } = await clientInfo();
    await visitorLimit(`customer-login:${ip}`, limit("LOGIN_PER_VISITOR"), 600);
    if (!(await shopOtpConfig()) && !(await mobileFromLoginProof(m, "demo"))) return { ok: false as const, error: await message("loginOff") };
    const verified = await mobileFromLoginProof(m, typeof proof === "string" ? proof : null);
    if (!verified) return { ok: false as const, error: await message("loginFailed") };
    // a proof signs in once: after "Sign out everywhere" the same proof can't open a new login
    if (typeof proof === "string" && proof !== "demo") {
      const fresh = await rateLimit(`login-proof:${sha256(proof)}`, 1, 7200).then(() => true, () => false);
      if (!fresh) return { ok: false as const, error: await message("loginFailed") };
    }
    await startCustomerSession(verified);
    after(() => linkVisitor(verified));
    revalidatePath("/account");
    return { ok: true as const };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "customer login failed", { err: String(err) });
    return { ok: false as const, error: err instanceof z.ZodError ? await message("badMobile") : await visitorMessage(err, "somethingWrong") };
  }
}

/** Checkout and the sample kit form: the delivery details used before with this mobile. Only for a number just verified by OTP; otherwise none. */
async function savedDetailsHere(mobile: unknown, proof: unknown): Promise<SavedDetails[]> {
  try {
    if (!hasDatabase()) return [];
    const { ip } = await clientInfo();
    await visitorLimit(`saved-details:${ip}`, limit("SAVED_DETAILS_PER_VISITOR"), 600);
    const verified = await mobileFromLoginProof(Mobile.parse(mobile), typeof proof === "string" ? proof : null);
    return verified ? await savedDetailsOf(verified) : [];
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "savedDetails failed", { err: String(err) });
    return []; // a convenience: without it the customer types the address
  }
}

export async function savedDetails(mobile: unknown, proof: unknown) {
  return shopAction("savedDetails", [mobile, proof], savedDetailsHere, () => []);
}

/** The PDF of an approved invoice or credit note, only for the customer whose order it is. */
async function downloadInvoiceHere(id: unknown) {
  try {
    const mobile = hasDatabase() ? await getCustomerMobile() : null;
    if (!mobile) return { ok: false as const, error: await message("loginFailed") };
    await rateLimit(`invoice:${mobile}`, 60, 600);
    const file = await customerPdf(z.uuid().parse(id), mobile);
    return file ? { ok: true as const, name: file.name, data: file.pdf.toString("base64") } : { ok: false as const, error: await message("somethingWrong") };
  } catch (err) {
    if (!(err instanceof AppError) && !(err instanceof z.ZodError)) log("error", "invoice download failed", { err: String(err) });
    return { ok: false as const, error: await visitorMessage(err, "somethingWrong") };
  }
}

export async function downloadInvoice(id: unknown) {
  return shopAction("downloadInvoice", [id], downloadInvoiceHere, async () => ({ ok: false as const, error: await message("somethingWrong") }));
}

async function customerLogoutHere(): Promise<{ ok: boolean }> {
  await endCustomerSession();
  await forgetVisitor();
  revalidatePath("/account");
  return { ok: true };
}

/** Log out. On the live website v1 ends the stored session; the cookie here is cleared either way. */
export async function customerLogout() {
  const r = await shopAction("customerLogout", [], customerLogoutHere, async () => ({ ok: false }));
  if (!r.ok && bridged()) { (await cookies()).delete(CUSTOMER_COOKIE); revalidatePath("/account"); }
  return r;
}

/** Opens Razorpay for an extra payment the admin asked for (Your orders → Pay). */
async function startExtraPaymentHere(code: unknown) {
  try {
    const mobile = await getCustomerMobile();
    if (!mobile) return { ok: false as const, error: await message("loginAgain") };
    const found = await findRequestForCustomer(z.string().max(20).parse(code), mobile);
    // a cancelled order takes no more money, even if a request on it was left open
    if (!found || found.request.status !== "open" || found.order.status === "cancelled") return { ok: false as const, error: await message("requestGone") };
    const pay = await getPaymentConfig();
    if (!pay) return { ok: false as const, error: await message("payOff") };
    const { ip } = await clientInfo();
    await rateLimit(`extra-pay:${ip}`, limit("PAY_PER_VISITOR"), 600);
    const { request: r, order } = found;
    let rzp = r.razorpayOrderId;
    if (!rzp) {
      rzp = await createRazorpayOrder(pay, { amountPaise: r.amount, receipt: r.code, notes: { order: order.code, request: r.code } });
      if (!rzp) return { ok: false as const, error: await message("payStartFailed") };
      // opened on two devices at the same moment: both use the first one's, or its payment would belong to nothing
      const q = schema.paymentRequests;
      const [mine] = await getDb().update(q).set({ razorpayOrderId: rzp, updatedAt: new Date() }).where(and(eq(q.id, r.id), isNull(q.razorpayOrderId))).returning({ id: q.id });
      if (!mine) rzp = (await getDb().select({ id: q.razorpayOrderId }).from(q).where(eq(q.id, r.id)))[0]?.id ?? rzp;
    }
    return {
      ok: true as const,
      razorpay: { keyId: pay.keyId, orderId: rzp, amount: r.amount, currency: "INR" },
      code: r.code, orderCode: order.code, mobile, name: order.contactName,
    };
  } catch (err) {
    if (!(err instanceof AppError)) log("error", "startExtraPayment failed", { err: String(err) });
    return { ok: false as const, error: await visitorMessage(err, "payStartFailed") };
  }
}

const ConfirmSchema = z.object({
  code: z.string().max(20),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});

/** Razorpay's window said the extra payment went through: checked with our Key Secret before it counts. */
async function confirmExtraPaymentHere(input: unknown) {
  const parsed = ConfirmSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: await message("payCheckFailed") };
  const v = parsed.data;
  try {
    const mobile = await getCustomerMobile();
    const found = mobile ? await findRequestForCustomer(v.code, mobile) : null;
    const pay = await getPaymentConfig({ requireEnabled: false });
    if (!found || !pay || found.request.razorpayOrderId !== v.razorpay_order_id
      || !checkoutSignatureOk(pay.keySecret, v.razorpay_order_id, v.razorpay_payment_id, v.razorpay_signature)) {
      log("warn", "extra payment confirmation rejected", { code: v.code, paymentId: v.razorpay_payment_id });
      if (pay && found?.request.razorpayOrderId === v.razorpay_order_id) alertPayment("rejected", { razorpayOrderId: v.razorpay_order_id, paymentId: v.razorpay_payment_id });
      return { ok: false as const, error: await message("payRejected", { id: v.code }) };
    }
    if (found.request.status !== "paid") {
      // Razorpay itself must say the payment is ours, for this amount, and captured
      const money = await capturedPayment(pay, v.razorpay_payment_id, v.razorpay_order_id, found.request.amount);
      if (money === "mismatch") return { ok: false as const, error: await message("payRejected", { id: v.code }) };
      if (money === "unknown") return { ok: false as const, error: await message("payUpdateFailed", { id: v.code }) };
    }
    const paid = await markRequestPaid(v.razorpay_order_id, v.razorpay_payment_id, "checkout");
    // null: the webhook was first, and sends the emails
    if (paid) await (paid.orderPaid ? announceOrderPaid(paid.orderPaid) : announceExtraPaid(paid));
    revalidatePath("/account");
    return { ok: true as const };
  } catch (err) {
    log("error", "confirmExtraPayment failed", { err: String(err), code: v.code });
    alertPayment("unconfirmed", { razorpayOrderId: v.razorpay_order_id, paymentId: v.razorpay_payment_id, reason: "Our site had a problem while checking the payment" });
    return { ok: false as const, error: await message("payUpdateFailed", { id: v.code }) };
  }
}

// the same rules as at checkout
const AddressSchema = z.object({
  order: z.string().max(20),
  address: z.string().trim().min(10).max(600),
  city: z.string().trim().min(2).max(120),
  pincode: z.string().regex(/^\d{6}$/),
});

/** Your orders → Change address: until the order is dispatched. The team is emailed. */
async function changeDeliveryAddressHere(input: unknown): Promise<{ ok: true } | { ok: false; error: string; closed?: boolean }> {
  try {
    const mobile = await getCustomerMobile();
    if (!mobile) return { ok: false, error: await message("loginAgain") };
    const parsed = AddressSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: await fieldMessage(parsed.error.issues[0]?.path[0], { address: "badAddress", city: "badCity", pincode: "badPincode" }) };
    const { order: code, ...to } = parsed.data;
    await rateLimit(`address:${mobile}`, limit("ADDRESS_PER_MOBILE"), 3600);
    const done = await setDeliveryAddress(code, mobile, to);
    if (!done) return { ok: false, error: await message("addressClosed"), closed: true };
    const { order, before, from } = done;
    // the team hears only about orders it was told of: not a checkout still waiting for its payment
    if (from && (order.paymentStatus === "paid" || order.paymentStatus === "demo_unpaid")) {
      const link = await adminLink(`/admin/orders/${order.code}`);
      after(() => Promise.all([tellTeam("orders", addressMail(order, from, link), order.id), mailAddressChanged(order, from), tickedFor("orders").then(told => tellDispatchAddress(order, before, order, told))]));
    }
    revalidatePath("/account");
    return { ok: true };
  } catch (err) {
    if (!(err instanceof AppError)) log("error", "changeDeliveryAddress failed", { err: String(err) });
    return { ok: false, error: await visitorMessage(err, "somethingWrong") };
  }
}

export async function changeDeliveryAddress(input: unknown) {
  return shopAction("changeDeliveryAddress", [input], changeDeliveryAddressHere, async () => ({ ok: false as const, error: await message("somethingWrong") }));
}

export async function customerLogin(mobile: unknown, proof: unknown) {
  return shopAction("customerLogin", [mobile, proof], customerLoginHere, async () => ({ ok: false as const, error: await message("somethingWrong") }));
}

export async function startExtraPayment(code: unknown) {
  return shopAction("startExtraPayment", [code], startExtraPaymentHere, async () => ({ ok: false as const, error: await message("payStartFailed") }));
}

export async function confirmExtraPayment(input: unknown) {
  return shopAction("confirmExtraPayment", [input], confirmExtraPaymentHere, async () => ({ ok: false as const, error: await message("payUpdateFailed", { id: String((input as { code?: unknown } | null)?.code ?? "") }) }));
}
