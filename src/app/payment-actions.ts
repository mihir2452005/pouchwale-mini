"use server";

import { z } from "zod";
import { shopAction } from "@/server/v1-client";
import { clientInfo } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { getPaymentConfig } from "@/server/integrations";
import { failedReason } from "@/server/payments";
import { alertPayment } from "@/server/payment-alerts";

const Trouble = z.object({
  razorpayOrderId: z.string().regex(/^order_[A-Za-z0-9]{1,40}$/),
  /** the attempt that failed; left out when Razorpay's window did not open at all */
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]{1,40}$/).optional(),
});

/**
 * The browser says a payment failed or Razorpay's window didn't open, so the team hears of it even when Razorpay's
 * webhook does not arrive. Nothing the browser writes ends up in the email: the reason is asked from Razorpay.
 */
async function reportPayTroubleHere(input: unknown): Promise<{ ok: boolean }> {
  const v = Trouble.safeParse(input);
  if (!v.success) return { ok: false };
  try {
    const { ip } = await clientInfo();
    await rateLimit(`pay-trouble:${ip}`, 10, 600);
    const { razorpayOrderId, paymentId } = v.data;
    if (!paymentId) { alertPayment("window", { razorpayOrderId }); return { ok: true }; }
    const cfg = await getPaymentConfig({ requireEnabled: false });
    const reason = cfg && await failedReason(cfg, paymentId, razorpayOrderId);
    if (reason === null) return { ok: false };
    alertPayment("failed", { razorpayOrderId, paymentId, reason });
    return { ok: true };
  } catch {
    return { ok: false }; // the customer sees their own message either way
  }
}

export async function reportPayTrouble(input: unknown): Promise<{ ok: boolean }> {
  return shopAction("reportPayTrouble", [input], reportPayTroubleHere, async () => ({ ok: false }));
}
