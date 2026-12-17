"use client";

import Link from "next/link";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { useCart } from "@/store/cart";
import OrderCard from "@/components/account/OrderCard";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Orders, tracking and reorder in one place.
 * Logged out: log in with a mobile number, or look up a single order by its number.
 * Logged in: every order placed with that number, each with its tracking a click away.
 * Staging: the login is a demo and orders live on this device only.
 */
export default function Account() {
  const params = useSearchParams();
  const { orders, ready } = useCart();
  const [mobile, setMobile] = useState("");
  const [otp, setOtp] = useState("");
  const [stage, setStage] = useState<"mobile" | "otp" | "in">("mobile");
  const [query, setQuery] = useState(params.get("order") ?? "");
  const [lookup, setLookup] = useState(params.get("order") ?? "");

  const found = orders.find(o => o.id === lookup.trim().toUpperCase());
  const mine = orders.filter(o => o.mobile === mobile);
  const logout = () => { setStage("mobile"); setOtp(""); };

  return (
    <>
    <div className="border-b-2 border-ink bg-blue">
      <div className="container-pw flex flex-wrap items-end justify-between gap-6 pb-10 pt-12 md:pb-12 md:pt-16">
        <div>
          <p className="chip !bg-yellow">Account</p>
          <h1 className="pw-mega mt-5 text-white">Orders &amp; <span className="text-yellow">tracking.</span></h1>
          <p className="lead mt-5 max-w-[48ch]">{stage === "in" ? `Logged in as +91 ${mobile}.` : "Log in to see every order, or track one with its order number."}</p>
        </div>
        {stage === "in" && <button type="button" className="btn btn-yellow" onClick={logout}>Log out</button>}
      </div>
    </div>
    <section className="container-pw pb-24 pt-2">

      <AnimatePresence mode="wait" initial={false}>
        {stage !== "in" ? (
          <motion.div key="out" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }}>
            {found && <div className="mt-10"><OrderCard key={found.id} order={found} defaultOpen /></div>}

            <div className="mt-10 grid gap-6 lg:grid-cols-2">
              <div className="stamp !bg-yellow-tint p-6 md:p-8">
                <h2 className="pw-h3">Log in with OTP</h2>
                <p className="meta mt-2">Your mobile number is your account. No passwords.</p>
                <label className="mt-6 block"><span className="field-label">Mobile number</span>
                  <input className="field" inputMode="numeric" autoComplete="tel-national" maxLength={10} value={mobile} disabled={stage === "otp"}
                    onChange={e => setMobile(e.target.value.replace(/\D/g, ""))} /></label>
                {stage === "otp" && (
                  <motion.label initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} className="mt-4 block overflow-hidden">
                    <span className="field-label">6-digit OTP</span>
                    <input className="field tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, ""))} />
                  </motion.label>
                )}
                <button type="button" className="btn btn-pink mt-6 w-full"
                  disabled={stage === "mobile" ? !/^[6-9]\d{9}$/.test(mobile) : otp.length !== 6}
                  onClick={() => setStage(stage === "mobile" ? "otp" : "in")}>
                  {stage === "mobile" ? "Send OTP" : "Verify and log in"}
                </button>
                {stage === "otp" && <button type="button" className="link-action mt-4 w-full justify-center text-fg2" onClick={logout}>Change number</button>}
              </div>

              <form className="stamp flex flex-col p-6 md:p-8" onSubmit={e => { e.preventDefault(); setLookup(query); }}>
                <h2 className="pw-h3">Track one order</h2>
                <p className="meta mt-2">The order number is on your confirmation, like PWM-123456.</p>
                <label className="mt-6 block"><span className="field-label">Order number</span>
                  <input className="field uppercase" placeholder="PWM-123456" value={query} onChange={e => setQuery(e.target.value)} /></label>
                <button className="btn btn-ink mt-6 w-full" disabled={!query.trim()}>Track order</button>
                <p role="status" className="mt-4 min-h-[44px] text-[15px] font-medium leading-[1.5] text-fg2">
                  {ready && lookup && !found && "We could not find that order on this device. Log in with your mobile number to see all your orders."}
                </p>
              </form>
            </div>
          </motion.div>
        ) : (
          <motion.div key="in" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.35, ease: EASE }} className="mt-10">
            {mine.length === 0 ? (
              <div className="stamp p-8 md:p-12">
                <p className="pw-h3">No orders yet</p>
                <p className="mt-2 text-[16px] font-medium text-fg2">Your first pouch takes a few minutes to design.</p>
                <Link href="/order" className="btn btn-pink mt-6">Design your pouch</Link>
              </div>
            ) : (
              <ul className="grid gap-6">
                {mine.map((o, i) => (
                  <motion.li key={o.id} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.06, duration: 0.35, ease: EASE }}>
                    <OrderCard order={o} defaultOpen={o.id === lookup.trim().toUpperCase() || (i === 0 && mine.length === 1)} />
                  </motion.li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
    </>
  );
}
