"use server";

import { z } from "zod";
import { after } from "next/server";
import { priceFor, ConfigSchema, type Quote } from "@/lib/pricing";
import { DEFAULT_CONFIG } from "@/lib/catalog";
import { createOrder, getOrderTracking, trackStep } from "@/server/store";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { AppError, log } from "@/server/errors";
import { isPhoneVerified } from "@/server/otp";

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
  const lines = await Promise.all(parsed.map(c => priceFor(c)));
  const sum = (k: keyof Quote) => lines.reduce((a, l) => a + (l[k] as number), 0);
  if (parsed.length > 0) after(() => trackStep("add_to_cart"));
  return { lines, subtotal: sum("subtotal"), gst: sum("gst"), shipping: sum("shipping"), total: sum("total") };
}

const CheckoutSchema = z.object({
  items: z.array(ConfigSchema).min(1).max(20),
  mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  name: z.string().trim().min(2).max(160),
  address: z.string().trim().min(10).max(600),
  city: z.string().trim().min(2, "Add your city").max(120),
  pincode: z.string().regex(/^\d{6}$/),
  // optional: only checked when given
  gst: z.union([z.literal(""), z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Check the GST number")]).optional(),
  // the customer ticked all four boxes: colour, ±quantity, extras paid before dispatch, no refund on cancellation
  acks: z.object({ colour: z.literal(true), qty: z.literal(true), extras: z.literal(true), cancel: z.literal(true) }),
  // signed proof that this mobile passed the OTP (required once OTP is switched on in the admin)
  otpProof: z.string().max(2000).optional(),
});

/**
 * STAGING DEMO: no payment is taken. The order is validated, re-priced on the server and saved to the database,
 * so it appears in the admin panel. In Phase 5 this creates a Razorpay order, and the order is marked paid only
 * after the server verifies the payment signature/webhook.
 */
export async function placeDemoOrder(input: unknown) {
  const result = CheckoutSchema.safeParse(input);
  if (!result.success) return { ok: false as const, error: result.error.issues[0]?.message ?? "Check your details" };
  try {
    const { otpProof, ...data } = result.data;
    if (!(await isPhoneVerified(data.mobile, otpProof))) return { ok: false as const, error: "Verify your mobile number with the OTP again." };
    const { ip } = await clientInfo();
    await rateLimit(`order:${ip}`, 10, 600);
    const order = await createOrder(data);
    after(() => trackStep("order_placed", false));
    return { ok: true as const, id: order.code, total: order.total, placedAt: order.placedAt.toISOString() };
  } catch (err) {
    if (err instanceof AppError) return { ok: false as const, error: err.message };
    log("error", "placeDemoOrder failed", { err: String(err) });
    return { ok: false as const, error: "We couldn't place your order just now. Please try again in a minute." };
  }
}

const TrackSchema = z.object({ code: z.string().regex(/^PWM-[A-Z0-9-]{3,40}$/i), mobile: z.string().regex(/^[6-9]\d{9}$/) });

/** Server Function: live status of one order for the shop's tracker (order number + the mobile it was placed with). */
export async function trackOrder(input: unknown) {
  const parsed = TrackSchema.safeParse(input);
  if (!parsed.success) return null;
  try {
    const { ip } = await clientInfo();
    await rateLimit(`track:${ip}`, 60, 600);
    return await getOrderTracking(parsed.data.code, parsed.data.mobile);
  } catch (err) {
    if (!(err instanceof AppError)) log("error", "trackOrder failed", { err: String(err) });
    return null; // the card keeps showing what it knows; tracking is not worth an error screen
  }
}
