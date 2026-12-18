"use server";

import { z } from "zod";
import { isValidGstin } from "@/lib/gstin";
import { priceFor, ConfigSchema, type Quote } from "@/lib/pricing";

/** Server Function: instant price for one configuration. */
export async function getQuote(config: unknown): Promise<Quote> {
  return priceFor(config);
}

/** Server Function: price a whole cart (re-priced on the server, never trusted from the browser). */
export async function quoteCart(items: unknown) {
  const parsed = z.array(ConfigSchema).max(20).parse(items);
  const lines = parsed.map(c => priceFor(c));
  const sum = (k: keyof Quote) => lines.reduce((a, l) => a + (l[k] as number), 0);
  return { lines, subtotal: sum("subtotal"), gst: sum("gst"), shipping: sum("shipping"), total: sum("total") };
}

const CheckoutSchema = z.object({
  items: z.array(ConfigSchema).min(1).max(20),
  mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  name: z.string().min(2),
  address: z.string().min(10),
  city: z.string().trim().min(2, "Add your city"),
  pincode: z.string().regex(/^\d{6}$/),
  // optional: only checked when given
  gst: z.union([z.literal(""), z.string().refine(isValidGstin, "Check the GST number")]).optional(),
  // the customer ticked all four boxes: colour, ±quantity, extras paid before dispatch, no refund on cancellation
  acks: z.object({ colour: z.literal(true), qty: z.literal(true), extras: z.literal(true), cancel: z.literal(true) }),
});

/**
 * STAGING DEMO ONLY. In Phase 5 this creates a Razorpay order, and the order is
 * marked paid only after the server verifies the payment signature/webhook.
 * Here no payment is taken: it validates the checkout and returns a demo order id.
 */
export async function placeDemoOrder(input: unknown) {
  const result = CheckoutSchema.safeParse(input);
  if (!result.success) return { ok: false as const, error: result.error.issues[0]?.message ?? "Check your details" };
  const quote = await quoteCart(result.data.items);
  const id = "PWM-" + Math.floor(100000 + Math.random() * 900000);
  return { ok: true as const, id, total: quote.total, placedAt: new Date().toISOString() };
}
