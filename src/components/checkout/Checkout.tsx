"use client";

import { useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CircleAlert, Lock } from "lucide-react";
import { confirmPayment, placeOrder } from "@/app/actions";
import { payWithRazorpay } from "./razorpay";
import { useCart } from "@/store/cart";
import { scrollToId } from "@/components/layout/SmoothScroll";
import OrderCard from "@/components/account/OrderCard";
import { usePhoneOtp } from "@/components/ui/usePhoneOtp";
import { useContent, useFill, useNames } from "@/content/SiteProvider";
import { isValidGstin } from "@/lib/gstin";

/** The four things the customer must accept before paying: each has its own required tick box (wording from Admin → Website content). */
const POINT_IDS = ["colour", "qty", "extras", "cancel"] as const;
type Ack = (typeof POINT_IDS)[number];
const NONE: Record<Ack, boolean> = { colour: false, qty: false, extras: false, cancel: false };
type Started = Extract<Awaited<ReturnType<typeof placeOrder>>, { mode: "razorpay" }>;


/**
 * Checkout, the end of the Order slide (id="checkout", so the cart drawer can jump straight here).
 * Once paid, the order and its tracking show right here.
 * Mobile login, delivery address and the four confirmations; the order moves only after the payment is verified on our server.
 */
export default function Checkout() {
  const { items, orders, ready, clear, saveOrder } = useCart();
  const { checkout: t } = useContent();
  const fill = useFill();
  const { describe } = useNames();
  const POINTS = POINT_IDS.map((id, i) => ({ id, text: fill(t.points[i]?.text ?? "") }));
  const [placedId, setPlacedId] = useState<string | null>(null);
  const placed = orders.find(o => o.id === placedId);
  // mobile + OTP: a real SMS once switched on in Admin → Payments & OTP, otherwise the demo
  const otp = usePhoneOtp();
  const { mobile, verified } = otp;
  const [form, setForm] = useState({ name: "", address: "", city: "", pincode: "", gst: "" });
  const [acks, setAcks] = useState(NONE);
  const agreed = POINTS.every(p => acks[p.id]);
  const left = POINTS.filter(p => !acks[p.id]).length;
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const gstOk = form.gst === "" || isValidGstin(form.gst);
  // flag a wrong number only once all 15 characters are in
  const gstBad = form.gst.length === 15 && !gstOk;
  const addressOk = gstOk && form.name.length > 1 && form.address.length > 9 && form.city.trim().length > 1 && /^\d{6}$/.test(form.pincode);
  const canPay = verified && addressOk && agreed && items.length > 0;
  const missing = !verified ? "Verify your mobile number to continue." : !addressOk ? "Add your delivery address to continue." : !agreed ? "Tick all four boxes to continue." : "";

  // an order waiting for its Razorpay payment: paying again reuses it, unless the cart or details changed
  const [started, setStarted] = useState<{ key: string; order: Started } | null>(null);

  const done = (r: { id: string; total: number; placedAt: string }) => {
    saveOrder({ id: r.id, total: r.total, placedAt: r.placedAt, items, mobile });
    clear();
    setStarted(null);
    setPlacedId(r.id);
    setTimeout(() => scrollToId("checkout"), 60);
  };

  const pay = () => start(async () => {
    setError("");
    const input = { items: items.map(({ product, finish, size, qty }) => ({ product, finish, size, qty })), mobile, ...form, acks, otpProof: otp.proof ?? undefined };
    const key = JSON.stringify([input.items, mobile, form]);
    let order = started?.key === key ? started.order : null;
    if (!order) {
      const res = await placeOrder(input).catch(() => null);
      if (!res) return setError("Couldn’t reach us. Check your connection and try again.");
      if (!res.ok) return setError(res.error);
      if (res.mode === "demo") return done(res); // payments switched off in the admin: demo order, no money taken
      order = res;
      setStarted({ key, order });
    }
    // Razorpay's own window; the order is marked paid only after our server checks the signature
    const outcome = await payWithRazorpay({ ...order.razorpay, code: order.id, mobile, name: form.name }).catch(() => null);
    if (!outcome) return setError("The payment window couldn’t load. Check your connection and tap Pay again.");
    if ("closed" in outcome) return setError(`Payment not finished. Your order ${order.id} is saved: tap Pay to try again.`);
    if ("failed" in outcome) return setError(`${outcome.failed} Tap Pay to try again (order ${order.id}).`);
    const confirmed = await confirmPayment({ code: order.id, mobile, ...outcome.paid }).catch(() => null);
    if (!confirmed) return setError(`Your payment went through, but we couldn’t reach our server to confirm it. Don’t pay again: order ${order.id} will update shortly.`);
    if (!confirmed.ok) return setError(confirmed.error);
    done(confirmed);
  });

  return (
    <section id="checkout" className="border-t-2 border-ink">
      <div className="border-b-2 border-ink bg-pink">
        <div className="container-pw pb-7 pt-8 md:pb-12 md:pt-14">
          <p className="chip !bg-yellow">{t.chip}</p>
          <h2 className="pw-mega mt-4 text-white max-sm:!text-[40px] md:mt-5">{t.title}</h2>
          <p className="mt-3 max-w-[60ch] text-[16px] font-bold leading-[1.45] md:mt-5 md:text-[20px]">{fill(t.lead)}</p>
        </div>
      </div>
      {placed ? (
        <div className="container-pw pb-24 pt-10 md:pt-14">
          <p className="pw-h2">{t.thanksTitle}</p>
          <p className="lead mt-3 max-w-[60ch]">{fill(t.thanksBody)}</p>
          <div className="mt-8"><OrderCard order={placed} defaultOpen /></div>
        </div>
      ) : ready && !items.length ? (
        <div className="container-pw pb-16 pt-8 md:pb-24 md:pt-14">
          <div className="stamp flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between md:p-8">
            <div>
              <p className="pw-h3">{t.emptyTitle}</p>
              <p className="mt-2 text-[16px] font-semibold text-fg2">{fill(t.emptyBody)}</p>
            </div>
            <button type="button" onClick={() => scrollToId("order")} className="btn btn-pink shrink-0">{t.emptyButton}</button>
          </div>
        </div>
      ) : (
      <div className="container-pw grid gap-8 pb-24 pt-10 md:pt-14 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
        <div className="space-y-6">
          {/* 1. Mobile + OTP */}
          <Panel n={1} title={t.step1} done={verified}>
            {verified ? (
              <p className="text-[16px] font-semibold">Verified · +91 {mobile}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-4">
                  <label className="min-w-[220px] flex-1">
                    <span className="field-label">Mobile number</span>
                    <input className="field" type="tel" inputMode="numeric" autoComplete="tel-national" maxLength={10} placeholder="10-digit mobile" value={mobile}
                      onChange={e => otp.setMobile(e.target.value)} />
                  </label>
                  {!otp.sent && <button type="button" className="btn btn-yellow" disabled={!otp.mobileOk || otp.pending} onClick={otp.send}>{otp.pending ? "Sending…" : "Send OTP"}</button>}
                </div>
                <AnimatePresence>
                  {otp.sent && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className="flex flex-wrap items-end gap-4 pt-4">
                        <label className="w-[200px]">
                          <span className="field-label">OTP from the SMS</span>
                          <input className="field tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={otp.code}
                            onChange={e => otp.setCode(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && otp.canVerify) otp.verify(); }} />
                        </label>
                        <button type="button" className="btn btn-ink" disabled={!otp.canVerify || otp.pending} onClick={otp.verify}>{otp.pending ? "Checking…" : "Verify"}</button>
                      </div>
                      <p className="meta mt-3" aria-live="polite">
                        Sent to +91 {mobile}.{" "}
                        {otp.wait > 0 ? `Resend in ${otp.wait}s.` : <button type="button" className="link-line font-bold" disabled={otp.pending} onClick={otp.send}>Resend OTP</button>}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
                {otp.error && (
                  <p role="alert" className="mt-3 flex items-center gap-2 text-[14px] font-bold">
                    <CircleAlert aria-hidden size={16} strokeWidth={2.6} className="shrink-0 text-pink-shade" />{otp.error}
                  </p>
                )}
              </>
            )}
          </Panel>

          {/* 2. Delivery */}
          <Panel n={2} title={t.step2} done={addressOk}>
            <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
              <label className="sm:col-span-2"><span className="field-label">Name / brand name</span>
                <input className="field" autoComplete="organization" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></label>
              <label className="sm:col-span-2"><span className="field-label">Full address</span>
                <textarea className="field min-h-[96px]" autoComplete="street-address" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} /></label>
              <label><span className="field-label">City</span>
                <input className="field" autoComplete="address-level2" value={form.city} onChange={e => setForm(f => ({ ...f, city: e.target.value }))} /></label>
              <label><span className="field-label">Pincode</span>
                <input className="field" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={form.pincode} onChange={e => setForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, "") }))} /></label>
              <label className="sm:col-span-2"><span className="field-label">GST number <span className="normal-case tracking-normal">(optional)</span></span>
                <input className={`field uppercase ${gstBad ? "!border-pink-shade" : ""}`} maxLength={15} placeholder="15 characters" aria-invalid={gstBad || undefined} aria-describedby="gst-note"
                  value={form.gst} onChange={e => setForm(f => ({ ...f, gst: e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "") }))} />
                <span id="gst-note" className={`mt-2 block text-[13px] font-semibold ${gstBad ? "font-bold text-pink-shade" : "text-fg2"}`}>
                  {gstBad ? "This GST number is not valid. Check each character."
                    : !gstOk ? `Enter all 15 characters (${form.gst.length} so far).`
                    : t.gstHint}
                </span></label>
            </div>
          </Panel>

          {/* 3. Terms */}
          <Panel n={3} title={t.step3} done={agreed}>
            {/* required: payment stays locked until all four are ticked (and the server rejects orders without them) */}
            <fieldset className="grid gap-3">
              <legend className="sr-only">Tick each box to confirm</legend>
              {POINTS.map(p => (
                <label key={p.id} className={`flex cursor-pointer gap-4 rounded-xl border-2 bg-white p-4 text-[15px] font-semibold leading-[1.5] transition-colors has-[:checked]:bg-yellow-tint ${!acks[p.id] && verified && addressOk ? "border-pink shadow-[4px_4px_0_0_var(--pw-pink)]" : "border-ink"}`}>
                  <input type="checkbox" required aria-required="true" aria-describedby="terms-note" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pw-pink)]"
                    checked={acks[p.id]} onChange={e => setAcks(a => ({ ...a, [p.id]: e.target.checked }))} />
                  <span>{p.text} <span aria-hidden className="text-pink-shade">*</span></span>
                </label>
              ))}
            </fieldset>
            <p id="terms-note" className={`mt-3 text-[14px] font-bold ${agreed ? "text-fg2" : "text-pink-shade"}`}>
              {agreed ? "Thank you — you can now pay." : `Required: tick all four boxes to pay${left < 4 ? ` (${left} left)` : ""}.`}
            </p>
          </Panel>
        </div>

        <aside className="lg:sticky lg:top-[104px] lg:self-start">
          <div className="stamp border-[3px] p-6 shadow-[8px_8px_0_0_var(--pw-ink)] md:p-8">
            <h3 className="pw-h3">{t.summaryTitle}</h3>
            <ul className="mt-4 divide-y-2 divide-ink">
              {items.map(i => <li key={i.key} className="py-3 text-[16px] font-bold">{describe(i)}</li>)}
              {!items.length && <li className="py-3 text-[16px] font-semibold">Nothing yet. <button type="button" onClick={() => scrollToId("order")} className="font-bold underline underline-offset-4">Design a pouch above</button></li>}
            </ul>
            <button className="btn btn-pink btn-pop mt-6 w-full" disabled={!canPay || pending} onClick={pay}>
              <Lock size={18} strokeWidth={2.6} /> {pending ? "Waiting for payment…" : t.pay}
            </button>
            {error
              ? <p role="alert" className="mt-3 text-[14px] font-bold text-pink-shade">{error}</p>
              : missing && items.length > 0 && <p className="meta mt-3">{missing}</p>}
          </div>
        </aside>
      </div>
      )}
    </section>
  );
}

function Panel({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <section className={`stamp p-6 md:p-8 ${done ? "!bg-yellow-tint" : ""}`}>
      <div className="mb-6 flex items-center gap-4">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-ink text-[16px] font-extrabold transition-colors ${done ? "bg-pink text-white" : "bg-yellow"}`}>
          {done ? <Check size={16} strokeWidth={3} /> : n}
        </span>
        <h3 className="pw-h4">{title}</h3>
      </div>
      {children}
    </section>
  );
}
