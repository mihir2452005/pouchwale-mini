"use client";

import { useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check } from "lucide-react";
import { useCart } from "@/store/cart";
import { addWorkingDays, describe, fmtDate, inr, DISPATCH_WORKING_DAYS } from "@/lib/catalog";
import { gsap, useGSAP, BOUNCE } from "@/animations/gsap";

const STAGES = [
  { title: "Payment received", body: "Verified on our server." },
  { title: "Artwork approved", body: "Our team checked your file. The 9-day clock starts now." },
  { title: "In production", body: "Printing and pouch making." },
  { title: "Quality checked", body: "Counted and packed. ±200 adjustments settled." },
  { title: "Dispatched", body: "Courier name and AWB number shared." },
];

/** Staging: a new order sits at "artwork approved" (stage 1) so the countdown is visible. */
export default function Tracker() {
  const params = useSearchParams();
  const { orders, ready } = useCart();
  const [query, setQuery] = useState(params.get("order") ?? "");
  const [active, setActive] = useState(params.get("order") ?? "");
  const order = orders.find(o => o.id === active.trim().toUpperCase());
  const root = useRef<HTMLDivElement>(null);

  const approved = order ? new Date(order.placedAt) : null;
  const dueBy = approved ? addWorkingDays(approved, DISPATCH_WORKING_DAYS) : null;
  const current = 1;

  useGSAP(() => {
    if (!order) return;
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      gsap.timeline({ defaults: { ease: BOUNCE } })
        .from(".tr-card", { y: 24, autoAlpha: 0, duration: 0.45 })
        .fromTo(".tr-fill", { scaleY: 0 }, { scaleY: current / (STAGES.length - 1), duration: 0.9, ease: "power2.inOut" }, "-=0.15")
        .from(".tr-stage", { x: -16, autoAlpha: 0, duration: 0.35, stagger: 0.08 }, "<")
        .from(".tr-clock", { y: 24, autoAlpha: 0, duration: 0.45 }, "-=0.5");
    });
  }, { scope: root, dependencies: [order?.id], revertOnUpdate: true });

  return (
    <section ref={root} className="container-pw pb-24">
      <form className="flex max-w-[560px] flex-wrap items-end gap-4" onSubmit={e => { e.preventDefault(); setActive(query); }}>
        <label className="min-w-[240px] flex-1">
          <span className="field-label">Order number</span>
          <input className="field uppercase" placeholder="PWM-123456" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <button className="btn btn-ink">Track</button>
      </form>

      {ready && active && !order && (
        <div className="panel mt-8 max-w-[560px] p-6">
          <p className="pw-h4">Order not found</p>
          <p className="mt-2 text-[16px] font-medium leading-[1.6] text-fg2">We could not find that order on this device. Login with your mobile number to see all your orders.</p>
        </div>
      )}

      {order && approved && dueBy && (
        <div className="mt-12 grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-12">
          <div className="tr-card panel p-6 md:p-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="pw-h4">Order {order.id}</h2>
              <p className="text-[16px] font-bold tabular-nums">{inr(order.total)}</p>
            </div>
            <p className="meta mt-2">{order.items.map(describe).join(" + ")}</p>

            <ol className="relative mt-8 space-y-6 border-t-2 border-ink/10 pt-8">
              <span aria-hidden className="absolute bottom-6 left-[15px] top-12 w-[2px] bg-ink/10" />
              <span aria-hidden className="tr-fill absolute bottom-6 left-[15px] top-12 w-[2px] origin-top bg-pink" />
              {STAGES.map((s, i) => {
                const done = i <= current;
                return (
                  <li key={s.title} className="tr-stage relative flex gap-4" aria-current={i === current ? "step" : undefined}>
                    <span className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 ${done ? "border-ink bg-pink text-white" : "border-ink/30 bg-white text-fg2"} text-[14px] font-bold`}>
                      {done ? <Check size={16} strokeWidth={3} /> : i + 1}
                    </span>
                    <div className="pt-1">
                      <p className={`text-[18px] font-bold leading-tight ${done ? "" : "text-fg2"}`}>{s.title}</p>
                      <p className="meta mt-1">{s.body}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="tr-clock self-start rounded-2xl border border-line bg-yellow p-6 shadow-pw-lg md:p-8">
            <p className="eyebrow">Dispatch by</p>
            <p className="pw-h2 mt-2">{fmtDate(dueBy)}</p>
            <p className="mt-6 border-t border-line pt-6 text-[16px] font-semibold leading-[1.6]">
              {DISPATCH_WORKING_DAYS} working days from artwork approval on {fmtDate(approved)}. If we miss it, you get a full refund — and you keep the pouches.
            </p>
            <p className="mt-3 text-[14px] font-semibold">Working days are Monday to Saturday.</p>
          </div>
        </div>
      )}
    </section>
  );
}
