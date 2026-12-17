"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Lock } from "lucide-react";
import { placeDemoOrder } from "@/app/actions";
import { useCart } from "@/store/cart";
import { scrollToY } from "@/components/layout/SmoothScroll";
import { useCatalog, useContent, useFill } from "@/content/SiteProvider";
import { track, visitorId } from "@/components/analytics/Beacon";

// The four confirmations every order needs; their wording is edited in Admin → Website content → Checkout.
const ACK_IDS = ["shade", "tolerance", "extras", "cancellation"] as const;
type AckId = (typeof ACK_IDS)[number];

/**
 * Checkout, as the second half of the Order page (id="checkout", so the cart drawer can jump straight here).
 * Mobile login, delivery address and the four confirmations; the order moves only after the payment is verified on our server.
 */
export default function Checkout() {
  const { items, clear, saveOrder } = useCart();
  const router = useRouter();
  const [mobile, setMobile] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [verified, setVerified] = useState(false);
  const [form, setForm] = useState({ name: "", address: "", pincode: "" });
  const [acks, setAcks] = useState<Record<AckId, boolean>>({ shade: false, tolerance: false, extras: false, cancellation: false });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const { describe } = useCatalog();
  const { checkout: c } = useContent();
  const fill = useFill();
  const ACKS = ACK_IDS.map(id => ({
    id, text: fill({ shade: c.ackShade, tolerance: c.ackTolerance, extras: c.ackExtras, cancellation: c.ackCancellation }[id]),
  }));
  const section = useRef<HTMLElement>(null);

  // funnel: someone with something in the cart scrolled down to checkout
  useEffect(() => {
    const el = section.current;
    if (!el || !items.length) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { track("checkout_view"); io.disconnect(); } }, { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [items.length]);

  const addressOk = form.name.length > 1 && form.address.length > 9 && /^\d{6}$/.test(form.pincode);
  const allAcks = Object.values(acks).every(Boolean);
  const canPay = verified && addressOk && allAcks && items.length > 0;
  const missing = !verified ? "Verify your mobile number to continue." : !addressOk ? "Add your delivery address to continue." : !allAcks ? "Confirm the four points above to continue." : "";

  const pay = () => start(async () => {
    setError("");
    const res = await placeDemoOrder({
      items: items.map(({ product, finish, size, qty }) => ({ product, finish, size, qty })),
      mobile, ...form, acks,
    }, visitorId());
    if (!res.ok) { setError(res.error); return; }
    saveOrder({ id: res.id, total: res.total, placedAt: res.placedAt, items, mobile });
    clear();
    router.push(`/account?order=${res.id}`);
  });

  return (
    <section id="checkout" ref={section} className="border-t-2 border-ink">
      <div className="border-b-2 border-ink bg-pink">
        <div className="container-pw pb-10 pt-12 md:pb-12 md:pt-14">
          <p className="chip !bg-yellow">Last step</p>
          <h2 className="pw-mega mt-5 text-white">Checkout</h2>
          <p className="mt-5 max-w-[60ch] text-[18px] font-bold leading-[1.45] md:text-[20px]">{fill(c.intro)}</p>
        </div>
      </div>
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

          {/* 3. Acknowledgements */}
          <Panel n={3} title="Before you pay" done={allAcks}>
            <ul className="divide-y-2 divide-ink overflow-hidden rounded-xl border-2 border-ink bg-white">
              {ACKS.map(a => (
                <li key={a.id}>
                  <label className="flex cursor-pointer gap-4 p-4 text-[16px] font-semibold leading-[1.5] transition-colors has-[:checked]:bg-yellow-tint">
                    <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pw-pink)]" checked={acks[a.id]} onChange={e => setAcks(s => ({ ...s, [a.id]: e.target.checked }))} />
                    {a.text}
                  </label>
                </li>
              ))}
            </ul>
          </Panel>
        </div>

        <aside className="lg:sticky lg:top-[104px] lg:self-start">
          <div className="stamp border-[3px] p-6 shadow-[8px_8px_0_0_var(--pw-ink)] md:p-8">
            <h3 className="pw-h3">You are ordering</h3>
            <ul className="mt-4 divide-y-2 divide-ink">
              {items.map(i => <li key={i.key} className="py-3 text-[16px] font-bold">{describe(i)}</li>)}
              {!items.length && <li className="py-3 text-[16px] font-semibold">Nothing yet. <button type="button" onClick={() => scrollToY(0)} className="font-bold underline underline-offset-4">Design a pouch above</button></li>}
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
