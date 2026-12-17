"use server";

import { z } from "zod";
import { priceFor, ConfigSchema, type Quote } from "@/lib/pricing";
import { CheckoutSchema, createOrder, recordEvent } from "@/server/store";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { AppError, log } from "@/server/errors";

/** Server Function: instant price for one configuration. */
export async function getQuote(config: unknown): Promise<Quote> {
  return priceFor(config);
}

/** Server Function: price a whole cart (re-priced on the server, never trusted from the browser). */
export async function quoteCart(items: unknown) {
  const parsed = z.array(ConfigSchema).max(20).parse(items);
  const lines = await Promise.all(parsed.map(c => priceFor(c)));
  const sum = (k: keyof Quote) => lines.reduce((a, l) => a + (l[k] as number), 0);
  return { lines, subtotal: sum("subtotal"), gst: sum("gst"), shipping: sum("shipping"), total: sum("total") };
}

/**
 * STAGING DEMO: no payment is taken. The order is validated, re-priced on the server and saved to the database,
 * so it appears in the admin panel. In Phase 5 this creates a Razorpay order, and the order is marked paid only
 * after the server verifies the payment signature/webhook.
 */
export async function placeDemoOrder(input: unknown, visitorId?: string) {
  const result = CheckoutSchema.safeParse(input);
  if (!result.success) return { ok: false as const, error: result.error.issues[0]?.message ?? "Check your details" };
  try {
    const { ip } = await clientInfo();
    await rateLimit(`order:${ip}`, 10, 600);
    const order = await createOrder(result.data);
    if (visitorId && /^[\w-]{8,64}$/.test(visitorId)) {
      await recordEvent({ type: "order_placed", visitorId, path: "/order" }).catch(() => {});
    }
    return { ok: true as const, id: order.code, total: order.total, placedAt: order.placedAt.toISOString() };
  } catch (err) {
    if (err instanceof AppError) return { ok: false as const, error: err.message };
    log("error", "placeDemoOrder failed", { err: String(err) });
    return { ok: false as const, error: "We couldn't place your order just now. Please try again in a minute." };
  }
}
