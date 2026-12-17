"use client";

import { useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Lock } from "lucide-react";
import { placeDemoOrder } from "@/app/actions";
import { useCart } from "@/store/cart";
import { scrollToId } from "@/components/layout/SmoothScroll";
import OrderCard from "@/components/account/OrderCard";
import LegalLink from "@/components/legal/LegalLink";
import { QTY_TOLERANCE, describe } from "@/lib/catalog";

/** What the customer should know before paying. All four are part of the Terms, so one tick covers them. */
const POINTS = [
  "Screen colours and the 3D preview are illustrative. The printed shade can differ slightly.",
  `Your order is ±${QTY_TOLERANCE} pieces. Missing pieces are refunded automatically.`,
  "Extra pieces ship with your order. You get a payment link for them after dispatch.",
  "Cancellations follow the cancellation rule in the Terms.",
] as const;


/**
 * Checkout, the end of the Order slide (id="checkout", so the cart drawer can jump straight here).
 * Once paid, the order and its tracking show right here.
 * Mobile login, delivery address and the four confirmations; the order moves only after the payment is verified on our server.
 */
export default function Checkout() {
  const { items, orders, ready, clear, saveOrder } = useCart();
  const [placedId, setPlacedId] = useState<string | null>(null);
  const placed = orders.find(o => o.id === placedId);
  const [mobile, setMobile] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [verified, setVerified] = useState(false);
  const [form, setForm] = useState({ name: "", address: "", pincode: "" });
  const [agreed, setAgreed] = useState(false); // one box: the terms already cover colour, quantity, extras and cancellation
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const addressOk = form.name.length > 1 && form.address.length > 9 && /^\d{6}$/.test(form.pincode);
  const canPay = verified && addressOk && agreed && items.length > 0;
  const missing = !verified ? "Verify your mobile number to continue." : !addressOk ? "Add your delivery address to continue." : !agreed ? "Tick the box to agree to the terms and continue." : "";

  const pay = () => start(async () => {
    setError("");
    const res = await placeDemoOrder({
      items: items.map(({ product, finish, size, qty }) => ({ product, finish, size, qty })),
      mobile, ...form, acks: { terms: agreed },
    });
    if (!res.ok) { setError(res.error); return; }
    saveOrder({ id: res.id, total: res.total, placedAt: res.placedAt, items, mobile });
    clear();
    setPlacedId(res.id);
    setTimeout(() => scrollToId("checkout"), 60);
  });

  return (
    <section id="checkout" className="border-t-2 border-ink">
      <div className="border-b-2 border-ink bg-pink">
        <div className="container-pw pb-7 pt-8 md:pb-12 md:pt-14">
          <p className="chip !bg-yellow">Last step</p>
          <h2 className="pw-mega mt-4 text-white max-sm:!text-[40px] md:mt-5">Checkout</h2>
          <p className="mt-3 max-w-[60ch] text-[16px] font-bold leading-[1.45] md:mt-5 md:text-[20px]">Three short steps. Your order moves only after the payment is verified on our server.</p>
        </div>
      </div>
      {placed ? (
        <div className="container-pw pb-24 pt-10 md:pt-14">
          <p className="pw-h2">Thank you — your order is in.</p>
          <p className="lead mt-3 max-w-[60ch]">Keep your order number handy. Tracking for this order is below.</p>
          <div className="mt-8"><OrderCard order={placed} defaultOpen /></div>
        </div>
      ) : ready && !items.length ? (
        <div className="container-pw pb-16 pt-8 md:pb-24 md:pt-14">
          <div className="stamp flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between md:p-8">
            <div>
              <p className="pw-h3">Your cart is empty.</p>
              <p className="mt-2 text-[16px] font-semibold text-fg2">Design a pouch above and add it to your cart — checkout opens right here.</p>
            </div>
            <button type="button" onClick={() => scrollToId("order")} className="btn btn-pink shrink-0">Design a pouch</button>
          </div>
        </div>
      ) : (
      <div className="container-pw grid gap-8 pb-24 pt-10 md:pt-14 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
        <div className="space-y-6">
          {/* 1. Mobile + OTP */}
          <Panel n={1} title="Login with your mobile" done={verified}>
            {verified ? (
              <p className="text-[16px] font-semibold">Verified · +91 {mobile}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-4">
                  <label className="min-w-[220px] flex-1">
                    <span className="field-label">Mobile number</span>
                    <input className="field" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={mobile}
                      onChange={e => setMobile(e.target.value.replace(/\D/g, ""))} />
                  </label>
                  {!otpSent && <button className="btn btn-yellow" disabled={!/^[6-9]\d{9}$/.test(mobile)} onClick={() => setOtpSent(true)}>Send OTP</button>}
                </div>
                <AnimatePresence>
                  {otpSent && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className="flex flex-wrap items-end gap-4 pt-4">
                        <label className="w-[200px]">
                          <span className="field-label">6-digit OTP</span>
                          <input className="field tracking-[0.4em]" inputMode="numeric" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ""))} />
                        </label>
                        <button className="btn btn-ink" disabled={otp.length !== 6} onClick={() => setVerified(true)}>Verify</button>
                      </div>
                      <p className="meta mt-3">Sent to +91 {mobile}.</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </Panel>

          {/* 2. Delivery */}
          <Panel n={2} title="Delivery address" done={addressOk}>
            <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
              <label className="sm:col-span-2"><span className="field-label">Name / brand name</span>
                <input className="field" autoComplete="organization" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></label>
              <label className="sm:col-span-2"><span className="field-label">Full address</span>
                <textarea className="field min-h-[96px]" autoComplete="street-address" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} /></label>
              <label><span className="field-label">Pincode</span>
                <input className="field" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={form.pincode} onChange={e => setForm(f => ({ ...f, pincode: e.target.value.replace(/\D/g, "") }))} /></label>
            </div>
          </Panel>

          {/* 3. Terms */}
          <Panel n={3} title="Before you pay" done={agreed}>
            <ul className="mb-4 grid gap-2 rounded-xl border-2 border-ink bg-white p-4 text-[15px] font-semibold leading-[1.5]">
              {POINTS.map(t => (
                <li key={t} className="flex gap-3"><span aria-hidden className="font-extrabold text-pink">•</span>{t}</li>
              ))}
            </ul>
            {/* required: payment stays locked until this is ticked (and the server rejects orders without it) */}
            <label className={`flex cursor-pointer gap-4 rounded-xl border-2 bg-white p-4 text-[16px] font-semibold leading-[1.5] transition-colors has-[:checked]:bg-yellow-tint ${!agreed && verified && addressOk ? "border-pink shadow-[4px_4px_0_0_var(--pw-pink)]" : "border-ink"}`}>
              <input type="checkbox" required aria-required="true" aria-describedby="terms-note" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pw-pink)]"
                checked={agreed} onChange={e => setAgreed(e.target.checked)} />
              <span>
                I have read and agree to the <LegalLink doc="terms" className="link-line text-ink">Terms &amp; Conditions</LegalLink> and{" "}
                <LegalLink doc="privacy" className="link-line text-ink">Privacy Policy</LegalLink>. <span aria-hidden className="text-pink-shade">*</span>
              </span>
            </label>
            <p id="terms-note" className={`mt-2 text-[14px] font-bold ${agreed ? "text-fg2" : "text-pink-shade"}`}>
              {agreed ? "Thank you — you can now pay." : "Required: you can pay only after ticking this box."}
            </p>
          </Panel>
        </div>

        <aside className="lg:sticky lg:top-[104px] lg:self-start">
          <div className="stamp border-[3px] p-6 shadow-[8px_8px_0_0_var(--pw-ink)] md:p-8">
            <h3 className="pw-h3">You are ordering</h3>
            <ul className="mt-4 divide-y-2 divide-ink">
              {items.map(i => <li key={i.key} className="py-3 text-[16px] font-bold">{describe(i)}</li>)}
              {!items.length && <li className="py-3 text-[16px] font-semibold">Nothing yet. <button type="button" onClick={() => scrollToId("order")} className="font-bold underline underline-offset-4">Design a pouch above</button></li>}
            </ul>
            <button className="btn btn-pink btn-pop mt-6 w-full" disabled={!canPay || pending} onClick={pay}>
              <Lock size={18} strokeWidth={2.6} /> {pending ? "Placing order…" : "Pay with Razorpay"}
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
