"use client";

import { reportPayTrouble } from "@/app/payment-actions";

/** Razorpay Standard Checkout in the browser: loads checkout.js once, then opens it for an order our server made. */

export type RazorpaySuccess = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type Instance = { open(): void; on(event: "payment.failed", cb: (r: { error?: { description?: string; metadata?: { payment_id?: string } } }) => void): void };
type Ctor = new (options: Record<string, unknown>) => Instance;

const SRC = "https://checkout.razorpay.com/v1/checkout.js";
let loading: Promise<Ctor> | null = null;

function loadCheckout(): Promise<Ctor> {
  const w = window as unknown as { Razorpay?: Ctor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  loading ??= new Promise<Ctor>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC; s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Razorpay did not load")));
    s.onerror = () => { loading = null; s.remove(); reject(new Error("Razorpay did not load")); };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Opens the payment window. Resolves with the payment ids and signature on success (to be checked by the server),
 * or with `{ closed: true }` / `{ failed: reason }` so the customer can try again on the same order.
 */
export async function payWithRazorpay(o: {
  keyId: string; orderId: string; amount: number; currency: string; code: string; mobile: string; name: string; email?: string;
  /** words for the window, from Admin → Website content → Checkout */
  shopName: string; description: string; failedReason: string;
}): Promise<{ paid: RazorpaySuccess } | { closed: true } | { failed: string }> {
  // the team hears about it too (Admin → Team emails); the customer never waits for that
  const report = (paymentId?: string) => void reportPayTrouble({ razorpayOrderId: o.orderId, paymentId }).catch(() => {});
  const Razorpay = await loadCheckout().catch(err => { report(); throw err; });
  return new Promise(resolve => {
    let failed: string | null = null;
    const rzp = new Razorpay({
      key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency,
      name: o.shopName, description: o.description,
      prefill: { contact: `+91${o.mobile}`, name: o.name, ...(o.email && { email: o.email }) },
      notes: { order: o.code },
      theme: { color: "#FE4587" },
      handler: (r: RazorpaySuccess) => resolve({ paid: r }),
      // the customer closed the window (after a failed attempt, report that reason)
      modal: { ondismiss: () => resolve(failed ? { failed } : { closed: true }), confirm_close: true },
    });
    // Razorpay keeps the window open after a failure so the customer can retry; remember why for when they close it
    rzp.on("payment.failed", r => {
      failed = r.error?.description ?? o.failedReason;
      if (r.error?.metadata?.payment_id) report(r.error.metadata.payment_id);
    });
    rzp.open();
  });
}
