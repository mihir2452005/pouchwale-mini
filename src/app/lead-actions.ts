"use server";

import { ORDER_CODE } from "@/lib/order-code";
import { z } from "zod";
import { bridgeContext, bridged } from "@/server/bridge";
import { sendAdminToLogin, shopAction, shopClosedHere, viaV1 } from "@/server/v1-client";
import { after } from "next/server";
import { CALLBACK_TOPICS } from "@/lib/forms";
import { createLead, linkVisitor, trackStep } from "@/server/store";
import { clientInfo } from "@/server/auth";
import { rateLimit, visitorLimit } from "@/server/rate-limit";
import { limit } from "@/server/limits";
import { AppError, log } from "@/server/errors";
import { message, visitorMessage, type MessageKey } from "@/server/messages";
import { announceKit, findKitForPayment, findSameKit, markKitPaid, setKitRazorpayOrder } from "@/server/kit-payment";
import { getPaymentConfig } from "@/server/integrations";
import { alertPayment } from "@/server/payment-alerts";
import { capturedPayment, checkoutSignatureOk, createRazorpayOrder } from "@/server/payments";
import { pricingForOrder } from "@/server/site";
import { demoOrdersAllowed, isPhoneProven, isPhoneVerified, shopOtpConfig } from "@/server/otp";
import { hasDatabase } from "@/server/db";
import { sha256 } from "@/server/crypto";
import { adminLink, leadMail, tellTeam } from "@/server/team-mail";
import { afterInTurn } from "@/server/in-turn";

// accepts "+91 98765 43210", "098765-43210" or "9876543210"
const phone = z.string()
  .transform(s => s.replace(/[\s-]/g, "").replace(/^(\+91|0)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/));

const SCHEMAS = {
  callback: z.object({
    name: z.string().trim().min(2).max(120),
    phone,
    topic: z.enum(CALLBACK_TOPICS),
    message: z.string().trim().max(2000).optional(),
  }),
  // free sample kit: where to post it
  sampleKit: z.object({
    name: z.string().trim().min(2).max(120),
    phone,
    email: z.email(),
    address: z.string().trim().min(10).max(600),
    city: z.string().trim().min(2).max(80),
    pincode: z.string().trim().regex(/^\d{6}$/),
    product: z.string().trim().max(200).optional(),
    phoneVerified: z.literal("1"),
  }),
};

/** Which message (Admin → Website content → Error messages) each field shows when it is not right. */
const FIELD_MESSAGES: Record<string, MessageKey> = {
  name: "needName", phone: "badMobile", topic: "pickTopic", email: "badEmail", address: "badAddress",
  city: "badCity", pincode: "badPincode", phoneVerified: "verifyMobile",
};

export type LeadKind = keyof typeof SCHEMAS;
export type LeadState =
  | { status: "idle" }
  /** `paid`: the shipping paid, in paise; `notice`: paid, but we could not confirm it yet */
  | { status: "ok"; ref: string; paid?: number; notice?: string }
  /** the kit's shipping is to be paid: the form opens Razorpay's window, then calls confirmKitPayment */
  | { status: "pay"; ref: string; razorpay: { keyId: string; orderId: string; amount: number; currency: string } }
  /** `reverify`: the OTP proof was not accepted (expired), so the form shows "Send OTP" again for the number */
  | { status: "error"; errors: Record<string, string[] | undefined>; reverify?: boolean };

/**
 * Server Function behind the enquiry forms (the free sample kit, and the call-back form if it is used again):
 * validated, rate limited, then saved as an enquiry (Admin → Enquiries) and linked to the customer with that mobile.
 * Problems are reported on the mobile-number field, because the form shows its messages under each field.
 */
async function submitLeadHere(kind: LeadKind, data: FormData): Promise<LeadState> {
  if (!Object.hasOwn(SCHEMAS, kind)) return { status: "error", errors: { form: [await message("checkDetails")] } };
  const schema: z.ZodType = SCHEMAS[kind]; // the forms differ, the handling does not
  const parsed = schema.safeParse(Object.fromEntries(data));
  if (!parsed.success) {
    const fields = Object.keys(z.flattenError(parsed.error).fieldErrors);
    const errors = Object.fromEntries(await Promise.all(fields.map(async f => [f, [await message(FIELD_MESSAGES[f] ?? "checkDetails")]] as [string, string[]])));
    return { status: "error", errors };
  }
  const d = parsed.data as Record<string, string | undefined>;
  if (!hasDatabase()) {
    // No database and no bridge to v1: on the internet that is a misconfiguration, so the visitor gets an error
    // instead of a reference for a request nobody will ever see.
    if (process.env.NODE_ENV === "production") {
      log("error", "submitLead: no database and no bridge to v1; request refused (check LIVE_SOURCE_URL and BRIDGE_SECRET)", { kind });
      const text = await message("leadFailed");
      return { status: "error", errors: { form: [text], phone: [text] } };
    }
    // a developer's computer without a database: checked, then answered with a reference; nothing is stored
    return { status: "ok", ref: `${kind === "sampleKit" ? "DG-KIT" : "PWM-CB"}-${Math.floor(1000 + Math.random() * 9000)}` };
  }
  try {
    // the sample kit needs a verified mobile: a signed proof from the OTP check (once OTP is switched on in the admin)
    if (kind === "sampleKit" && !(await isPhoneVerified(d.phone!, data.get("otpProof")?.toString()))) {
      return { status: "error", errors: { phone: [await message("verifyAgain")] }, reverify: true };
    }
    // a call-back needs no OTP form, but once OTP is on its number must be checked too
    if (kind === "callback" && (await shopOtpConfig()) && !(await isPhoneVerified(d.phone!, data.get("otpProof")?.toString()))) {
      return { status: "error", errors: { phone: [await message("verifyAgain")] }, reverify: true };
    }
    const address = d.city ? `${d.address}, ${d.city}` : d.address;
    // the kit is free, its shipping is not (Admin → Prices). A live website still on the version without payment does not
    // send kitPay, so its form keeps working as before; the browser can't leave it out (submitLead below sets it)
    const fee = kind === "sampleKit" && (!bridgeContext() || data.get("kitPay") === "1") ? (await pricingForOrder()).kitShippingPaise : 0;
    const pay = fee ? await getPaymentConfig() : null;
    if (fee && !pay && !demoOrdersAllowed()) {
      log("error", "sample kit refused: its shipping can't be paid while payments are switched off (Admin → Payments & OTP)");
      alertPayment("off");
      const text = await message("leadFailed");
      return { status: "error", errors: { form: [text] } };
    }
    const same = pay ? await findSameKit({ phone: d.phone!, name: d.name!, email: d.email, address, pincode: d.pincode, product: d.product }, fee) : null;
    if (same?.paymentStatus === "paid") return { status: "ok", ref: same.ref, paid: fee };
    const { ip } = await clientInfo();
    if (pay && same) {
      await visitorLimit(`kit-pay:${ip}`, limit("PAY_PER_VISITOR"), 600);
      return await startKitPayment(pay, same.id, same.ref, fee, same.razorpayOrderId);
    }
    await visitorLimit(`lead:${ip}`, limit("LEADS_PER_VISITOR"), limit("LEADS_VISITOR_MINUTES") * 60);
    // per number and for the whole shop per day, so strangers' numbers can't flood the list and the team's inbox
    await visitorLimit(`lead:mobile:${kind}:${sha256(d.phone!)}`, limit("LEADS_PER_MOBILE"), limit("LEADS_MOBILE_HOURS") * 3600);
    await rateLimit(`lead:all:${kind}`, limit("LEADS_PER_DAY"), 86400);
    const lead = await createLead({
      kind, name: d.name!, phone: d.phone!, topic: d.topic, message: d.message,
      email: d.email, address, pincode: d.pincode, product: d.product, phoneVerified: await isPhoneProven(d.phone!, data.get("otpProof")?.toString()),
      ...(fee ? { amount: fee, paymentStatus: pay ? "pending" as const : "demo_unpaid" as const } : {}),
    });
    after(() => linkVisitor(d.phone!));
    // nobody is told about a kit until its shipping is paid
    if (pay) return await startKitPayment(pay, lead.id, lead.ref, fee, null);
    if (kind === "sampleKit") after(() => trackStep("sample_kit"));
    const link = await adminLink("/admin/enquiries");
    afterInTurn(() => (kind === "sampleKit" ? announceKit(lead, link) : tellTeam(kind, leadMail(lead, link))));
    return { status: "ok", ref: lead.ref };
  } catch (err) {
    if (!(err instanceof AppError)) log("error", "submitLead failed", { kind, err: String(err) });
    const text = await visitorMessage(err, "leadFailed");
    return { status: "error", errors: { form: [text], phone: [text] } };
  }
}

/** The Razorpay order for a kit's shipping (made once per request), for the browser to open. */
async function startKitPayment(pay: { keyId: string; keySecret: string }, id: string, ref: string, amount: number, made: string | null): Promise<LeadState> {
  let orderId = made ?? await createRazorpayOrder(pay, { amountPaise: amount, receipt: ref, notes: { kit: ref } });
  if (!orderId) return { status: "error", errors: { form: [await message("payStartFailed")] } };
  if (!made) orderId = await setKitRazorpayOrder(id, orderId);
  return { status: "pay", ref, razorpay: { keyId: pay.keyId, orderId, amount, currency: "INR" } };
}

const ConfirmKit = z.object({
  ref: z.string().regex(ORDER_CODE),
  mobile: z.string().regex(/^[6-9]\d{9}$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});
type KitConfirmed = { ok: true; paid: number } | { ok: false; error: string; paidPending?: true };

/** Razorpay's window said the kit's shipping was paid: checked with our Key Secret and with Razorpay before it counts. */
async function confirmKitPaymentHere(input: unknown): Promise<KitConfirmed> {
  const parsed = ConfirmKit.safeParse(input);
  if (!parsed.success) return { ok: false, error: await message("payCheckFailed") };
  const v = parsed.data;
  try {
    const { ip } = await clientInfo();
    await rateLimit(`pay-confirm:${ip}`, limit("PAY_PER_VISITOR"), 600);
    const [pay, kit] = await Promise.all([getPaymentConfig({ requireEnabled: false }), findKitForPayment(v.ref, v.mobile)]);
    if (!pay || !kit?.razorpayOrderId || !kit.amount || kit.razorpayOrderId !== v.razorpay_order_id
      || !checkoutSignatureOk(pay.keySecret, kit.razorpayOrderId, v.razorpay_payment_id, v.razorpay_signature)) {
      log("warn", "sample kit payment confirmation rejected", { ref: v.ref, paymentId: v.razorpay_payment_id });
      if (pay && kit?.razorpayOrderId === v.razorpay_order_id) alertPayment("rejected", { razorpayOrderId: v.razorpay_order_id, paymentId: v.razorpay_payment_id });
      return { ok: false, error: await message("payRejected", { id: v.ref }) };
    }
    const money = kit.paymentStatus === "paid" ? "captured" : await capturedPayment(pay, v.razorpay_payment_id, kit.razorpayOrderId, kit.amount);
    if (money === "mismatch") return { ok: false, error: await message("payRejected", { id: v.ref }) };
    if (money === "unknown") return { ok: false, error: await message("payUpdateFailed", { id: v.ref }), paidPending: true };
    const paid = await markKitPaid(kit.razorpayOrderId, v.razorpay_payment_id);
    if (paid) {
      const link = await adminLink("/admin/enquiries");
      after(() => trackStep("sample_kit"));
      afterInTurn(() => announceKit(paid, link));
    }
    return { ok: true, paid: kit.amount };
  } catch (err) {
    log("error", "confirmKitPayment failed", { err: String(err), ref: v.ref });
    alertPayment("unconfirmed", { razorpayOrderId: v.razorpay_order_id, paymentId: v.razorpay_payment_id, reason: "Our site had a problem while checking the payment" });
    // Razorpay took the money; the webhook finishes it
    return { ok: false, error: await message("payUpdateFailed", { id: v.ref }), paidPending: true };
  }
}

export async function confirmKitPayment(input: unknown): Promise<KitConfirmed> {
  return shopAction("confirmKitPayment", [input], confirmKitPaymentHere, async () => ({ ok: false as const, error: await message("payUpdateFailed", { id: String((input as { ref?: unknown } | null)?.ref ?? "") }), paidPending: true as const }));
}

export async function submitLead(kind: LeadKind, data: FormData): Promise<LeadState> {
  if (!bridged()) {
    if (await shopClosedHere()) {
      await sendAdminToLogin();
      return { status: "error", errors: { form: [await message("somethingWrong")] } };
    }
    return submitLeadHere(kind, data);
  }
  // the live website: the form goes to v1 as plain fields
  const fields = Object.fromEntries([...data.entries()].filter((e): e is [string, string] => typeof e[1] === "string"));
  fields.kitPay = "1"; // this version can take the kit's shipping payment (set here, never by the browser)
  try {
    return await viaV1<LeadState>("submitLead", [kind, fields]);
  } catch (err) {
    log("error", "bridge unavailable", { action: "submitLead", err: String(err) });
    return { status: "error", errors: { form: [await message("somethingWrong")] } };
  }
}
