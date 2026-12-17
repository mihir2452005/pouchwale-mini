"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BadgePercent, Check, CreditCard, Image as ImageIcon, Layers, Plus, Timer, Truck, type LucideIcon } from "lucide-react";
import { useReveals } from "@/animations/gsap";

type Step = { title: string; body: string; icon: LucideIcon; tint: string; points: string[] };

// The customer flow from roadmap §01: configure → instant price → artwork → pay → 9-day clock → track.
const STEPS: Step[] = [
  { title: "Configure", icon: Layers, tint: "bg-pink",
    body: "Pick your pouch, finish, size and quantity — one simple step at a time.",
    points: ["Stand-Up or Stand-Up + Zipper", "Matte or Gloss", "500, 1,000 or 2,000 pieces"] },
  { title: "Instant price", icon: BadgePercent, tint: "bg-blue",
    body: "Your full price appears the moment you choose — calculated on our server, never guessed.",
    points: ["Price per piece", "GST shown up front", "Shipping included in the breakdown"] },
  { title: "Upload artwork", icon: ImageIcon, tint: "bg-orange",
    body: "Upload now or after payment — your call. See it on a 3D pouch right away.",
    points: ["Templates for every size", "Our team reviews every file", "Upload is not approval"] },
  { title: "Pay securely", icon: CreditCard, tint: "bg-yellow",
    body: "Pay with Razorpay. Every payment is verified on our server before your order moves.",
    points: ["Login with mobile + OTP", "Every rule shown before you pay", "UPI, cards or netbanking"] },
  { title: "9-day clock", icon: Timer, tint: "bg-pink",
    body: "The moment our team approves your artwork, your 9-working-day dispatch clock starts.",
    points: ["Live countdown in your account", "Missed it? Full refund", "You still get your pouches"] },
  { title: "Track & receive", icon: Truck, tint: "bg-blue",
    body: "Courier name and AWB number land in your account the day we dispatch.",
    points: ["Order tracking", "Payment history and invoices", "One-click reorder"] },
];
const DWELL = 5200; // ms each step stays up while the section plays on its own
const EASE = [0.22, 1, 0.36, 1] as const;

function Points({ step }: { step: Step }) {
  return (
    <ul className="grid gap-3">
      {step.points.map(p => (
        <li key={p} className="flex items-center gap-3 text-[16px] font-semibold">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 border-ink bg-yellow text-ink"><Check size={14} strokeWidth={3} aria-hidden /></span>
          {p}
        </li>
      ))}
    </ul>
  );
}

/**
 * How ordering works, as six steps the visitor opens themselves. Nothing here is tied to scrolling:
 * the page scrolls normally, the steps play through slowly while on screen, and a click, tap or key press takes over.
 */
export default function HowItWorks() {
  const scope = useReveals<HTMLElement>();
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const touched = useRef(false);
  const step = STEPS[active];

  // play only while the section is on screen, and never once the visitor has chosen a step or prefers reduced motion
  useEffect(() => {
    const el = scope.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(([e]) => setPlaying(e.isIntersecting && !touched.current), { threshold: 0.45 });
    io.observe(el);
    return () => io.disconnect();
  }, [scope]);
  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(() => setActive(a => (a + 1) % STEPS.length), DWELL);
    return () => clearTimeout(id);
  }, [playing, active]);

  const choose = (i: number) => { touched.current = true; setPlaying(false); setActive(i); };

  return (
    <section id="how" ref={scope} className="border-t-2 border-ink bg-white py-24 md:py-32">
      <div className="container-pw">
        <div className="max-w-[640px]">
          <p data-reveal className="eyebrow flex items-center gap-3 text-fg2"><span aria-hidden className="h-px w-10 bg-ink/40" />How it works</p>
          <h2 data-reveal="lines" className="pw-h1 mt-6">
            <span className="line-mask"><span>Six steps from idea</span></span>
            <span className="line-mask"><span className="text-pink-shade">to dispatch.</span></span>
          </h2>
        </div>

        <div data-reveal className="mt-14 grid items-start gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16">
          <ol className="border-t-2 border-ink">
            {STEPS.map((s, i) => {
              const on = i === active;
              return (
                <li key={s.title} className="relative border-b-2 border-ink">
                  <button type="button" aria-expanded={on} aria-controls={`how-panel-${i}`} id={`how-tab-${i}`} onClick={() => choose(i)}
                    className="group flex w-full items-center gap-5 py-5 text-left md:py-6">
                    <span className={`h-display w-12 text-[30px] leading-none tabular-nums transition-colors duration-300 ${on ? "text-pink-shade" : "text-ink/30 group-hover:text-ink"}`}>{String(i + 1).padStart(2, "0")}</span>
                    <span className={`pw-h3 flex-1 transition-colors duration-300 ${on ? "" : "text-ink/55 group-hover:text-ink"}`}>{s.title}</span>
                    <Plus size={22} strokeWidth={2.6} aria-hidden className={`shrink-0 transition-transform duration-300 ease-pw ${on ? "rotate-45" : "text-ink/45"}`} />
                  </button>
                  <AnimatePresence initial={false}>
                    {on && (
                      <motion.div id={`how-panel-${i}`} role="region" aria-labelledby={`how-tab-${i}`} className="overflow-hidden"
                        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.4, ease: EASE }}>
                        <div className="pb-7 pl-[68px] pr-8">
                          <p className="max-w-[44ch] text-[17px] font-medium leading-[1.6] text-fg2">{s.body}</p>
                          {/* on small screens the checklist lives here; on wide screens it is in the card alongside */}
                          <div className="mt-5 lg:hidden"><Points step={s} /></div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {/* while it plays on its own, a hairline fills to show when the next step arrives */}
                  {on && playing && (
                    <motion.span key={`bar-${i}`} aria-hidden className="absolute bottom-[-2px] left-0 h-[4px] w-full origin-left bg-pink"
                      initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: DWELL / 1000, ease: "linear" }} />
                  )}
                </li>
              );
            })}
          </ol>

          <div aria-hidden className="sticky top-[104px] hidden lg:block">
            <div className={`relative overflow-hidden rounded-[20px] border-[3px] border-ink p-10 shadow-[8px_8px_0_0_var(--pw-ink)] transition-colors duration-300 ${step.tint}`}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={active} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -14, opacity: 0 }} transition={{ duration: 0.32, ease: EASE }}>
                  <div className="flex items-start justify-between">
                    <span className="grid h-20 w-20 place-items-center rounded-full border-2 border-ink bg-white"><step.icon size={32} strokeWidth={2.4} /></span>
                    <span className="h-display text-[120px] leading-[0.8] text-ink/25 tabular-nums">{String(active + 1).padStart(2, "0")}</span>
                  </div>
                  <p className="pw-h2 mt-10">{step.title}</p>
                  <div className="stamp mt-8 p-6"><Points step={step} /></div>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
