"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, RotateCcw } from "lucide-react";
import { useWebGL } from "@/components/three/webgl";
import { useReveals } from "@/animations/gsap";
import { DISPATCH_WORKING_DAYS } from "@/lib/catalog";

const LAST = DISPATCH_WORKING_DAYS;

/** What happens on which working day. Indicative: the guarantee is the dispatch on the last day, not each step. */
const PHASES = [
  { from: 0, to: 0, label: "Day 0", short: "Approved", title: "Artwork approved", body: "Your payment is in and our team has checked and approved your artwork. That approval starts the clock." },
  { from: 1, to: 6, label: "Days 1–6", short: "Production", title: "Printing and pouch making", body: "Your design is printed, finished in matte or gloss, then formed and sealed into stand-up pouches." },
  { from: 7, to: 8, label: "Days 7–8", short: "Quality check", title: "Quality check", body: "Pouches from your run are inspected for print, seals and size before anything is packed." },
  { from: 9, to: LAST, label: `Day ${LAST}`, short: "Dispatch", title: "Packed and dispatched", body: "Cartons are sealed and handed to the courier. The clock stops when your order leaves with an AWB number." },
] as const;

/** What the pouch is doing in the animation on each working day. Illustrative, like the schedule itself. */
const WORK = ["Artwork approved", "Printing", "Printing", "Folding", "Sealing the sides", "Closing the zipper", "Pouch formed", "Quality check", "Quality check", "Packed for dispatch"];
const CHECKS = ["Print", "Seals", "Size"];

const PromiseScene = dynamic(() => import("./PromiseScene"), { ssr: false });

const RULES = [
  { title: "Missed it? Full refund.", body: "Everything you paid comes back — and your pouches still reach you." },
  { title: "A fair clock", body: "If a change on your side causes a delay, the clock restarts from the new approval." },
  { title: "Honest limits", body: "Events outside our control are not covered. Everything else is on us." },
];

const phaseOf = (day: number) => PHASES.findIndex(p => day >= p.from && day <= p.to);
const STEP = 1250; // ms per working day while the section plays through once
const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * The dispatch promise, acted out by a live 3D pouch: pick a working day and the pouch does that day's work
 * (print, fold, seal, zip, stand, inspection, into the carton). It plays through once when it scrolls into view;
 * a click on any day takes over. Nothing to drag.
 * This is an explainer. A real order's countdown is driven by server timestamps in the account area.
 */
export default function Timeline() {
  const scope = useReveals<HTMLElement>();
  const stage = useRef<HTMLDivElement>(null);
  const dayRef = useRef(0);
  const webgl = useWebGL();
  const [day, setDay] = useState(0);
  const [auto, setAuto] = useState(false);
  const [near, setNear] = useState(false);       // close enough to load the 3D scene
  const [onScreen, setOnScreen] = useState(false);
  const touched = useRef(false);
  const phase = phaseOf(day);
  const p = PHASES[phase];

  useEffect(() => { dayRef.current = day; }, [day]);

  // load the scene shortly before it is needed, draw it only while visible, and play once on first sight
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const load = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); load.disconnect(); } }, { rootMargin: "600px" });
    const see = new IntersectionObserver(([e]) => {
      setOnScreen(e.isIntersecting);
      if (e.isIntersecting && e.intersectionRatio >= 0.55 && !touched.current && !reduce) { touched.current = true; setAuto(true); }
    }, { threshold: [0, 0.55] });
    load.observe(el); see.observe(el);
    return () => { load.disconnect(); see.disconnect(); };
  }, []);
  useEffect(() => {
    if (!auto) return;
    const last = day >= LAST;
    const id = setTimeout(() => (last ? setAuto(false) : setDay(n => n + 1)), last ? 0 : STEP);
    return () => clearTimeout(id);
  }, [auto, day]);

  const take = (d: number) => { touched.current = true; setAuto(false); setDay(Math.min(LAST, Math.max(0, d))); };
  const replay = () => { touched.current = true; setDay(0); setAuto(true); };

  return (
    <section ref={scope} id="promise" className="border-t-2 border-ink bg-blue py-24 text-ink md:py-32">
      <div className="container-pw">
        <div className="grid items-end gap-8 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
          <div>
            <p data-reveal className="eyebrow flex items-center gap-3"><span aria-hidden className="h-px w-10" />The {LAST}-day promise</p>
            <h2 data-reveal="lines" className="pw-h1 mt-6 text-white">
              <span className="line-mask"><span>Dispatched on time.</span></span>
              <span className="line-mask"><span className="text-yellow">Or your money back.</span></span>
            </h2>
          </div>
          <p data-reveal="text" className="lead max-w-[44ch]">
            The clock starts when our team approves your artwork and stops when your order leaves with an AWB number.
          </p>
        </div>

        <div data-reveal className="mt-14 grid items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
          <div className="order-2 lg:order-1">
            <p className="flex items-end gap-4" aria-hidden>
              <span className="h-display relative block h-[130px] w-[100px] overflow-hidden text-[150px] leading-[0.86] text-yellow md:h-[190px] md:w-[140px] md:text-[220px]" style={{ WebkitTextStroke: "3px var(--pw-ink)" }}>
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={day} className="absolute inset-x-0 top-0 text-center tabular-nums"
                    initial={{ y: "60%", opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: "-60%", opacity: 0 }}
                    transition={{ duration: 0.45, ease: EASE }}>
                    {day}
                  </motion.span>
                </AnimatePresence>
              </span>
              <span className="pb-3 text-[14px] font-extrabold uppercase tracking-[0.06em]">Working<br />day</span>
            </p>
            <div aria-live="polite" className="mt-8 min-h-[170px]">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={phase} initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }}
                  transition={{ duration: 0.3, ease: EASE }}>
                  <p className="chip !bg-yellow">{p.label}</p>
                  <h3 className="pw-h2 mt-4 text-white">{p.title}</h3>
                  <p className="mt-4 max-w-[48ch] text-[18px] font-bold leading-[1.5]">{p.body}</p>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          {/* the live pouch: it does the work of the chosen day */}
          <div ref={stage} className="relative order-1 h-[360px] overflow-hidden rounded-[20px] border-[3px] border-ink bg-white shadow-[8px_8px_0_0_var(--pw-ink)] sm:h-[440px] lg:order-2 lg:h-[500px]">
            <div aria-hidden className="pw-blob absolute left-1/2 top-1/2 h-[62%] w-[62%] -translate-x-1/2 -translate-y-1/2 bg-yellow-tint" />
            {near && webgl && <PromiseScene day={dayRef} active={onScreen} className="absolute inset-0" />}
            {webgl === false && <p className="absolute inset-0 grid place-items-center px-8 text-center text-[16px] font-semibold text-fg2">The animated pouch needs 3D support, which this device does not have.</p>}

            <div className="absolute left-5 top-5 flex items-center gap-3">
              <span className="grid h-9 min-w-9 place-items-center rounded-full border-2 border-ink bg-pink px-2 text-[14px] font-extrabold tabular-nums text-white">{day}</span>
              <span className="overflow-hidden">
                <motion.span key={WORK[day]} className="block text-[14px] font-extrabold uppercase tracking-[0.04em]" initial={{ y: "100%" }} animate={{ y: 0 }} transition={{ duration: 0.35, ease: EASE }}>
                  {WORK[day]}
                </motion.span>
              </span>
            </div>

            <AnimatePresence>
              {phase === 2 && (
                <motion.ul key="checks" exit={{ opacity: 0 }} className="absolute bottom-5 right-5 grid gap-2">
                  {CHECKS.map((c, i) => (
                    <motion.li key={c} initial={{ x: 16, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.5 + i * 0.35, duration: 0.35, ease: EASE }}
                      className="flex items-center gap-2 rounded-full border-2 border-ink bg-white py-1 pl-1 pr-3.5 text-[13px] font-extrabold uppercase tracking-[0.04em]">
                      <span className="grid h-5 w-5 place-items-center rounded-full border-2 border-ink bg-yellow text-ink"><Check size={12} strokeWidth={3.5} aria-hidden /></span>{c}
                    </motion.li>
                  ))}
                </motion.ul>
              )}
              {phase === 3 && (
                <motion.p key="awb" initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: 0.9, duration: 0.4, ease: EASE }}
                  className="absolute bottom-5 right-5 flex items-center gap-2 rounded-full border-2 border-ink bg-yellow py-1 pl-1 pr-3.5 text-[13px] font-extrabold uppercase tracking-[0.04em] text-ink">
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-yellow"><Check size={12} strokeWidth={3.5} aria-hidden /></span>Clock stopped
                </motion.p>
              )}
            </AnimatePresence>
            <p className="absolute bottom-5 left-5 text-[11px] font-extrabold uppercase tracking-[0.06em] text-fg2">Illustrative animation</p>
          </div>
        </div>

        {/* the days: click or tap one, or use the arrow keys */}
        <div data-reveal className="mt-12">
          <div role="tablist" aria-label="Working day" className="relative grid grid-cols-10"
            onKeyDown={e => {
              const to = { ArrowRight: day + 1, ArrowLeft: day - 1, Home: 0, End: LAST }[e.key];
              if (to === undefined || to < 0 || to > LAST) return;
              e.preventDefault(); take(to);
              (e.currentTarget.querySelectorAll("button")[to] as HTMLElement).focus();
            }}>
            <span aria-hidden className="absolute left-[5%] right-[5%] top-1/2 h-[3px] -translate-y-1/2 bg-ink" />
            <span aria-hidden className="absolute left-[5%] top-1/2 h-[7px] -translate-y-1/2 border-y-2 border-ink bg-yellow transition-[width] duration-700 ease-pw" style={{ width: `${(day / LAST) * 90}%` }} />
            {Array.from({ length: LAST + 1 }, (_, i) => {
              const on = i === day;
              return (
                <button key={i} type="button" role="tab" aria-selected={on} aria-label={`Day ${i}: ${WORK[i]}`} tabIndex={on ? 0 : -1} onClick={() => take(i)}
                  className="group relative grid h-12 place-items-center">
                  <span className={`grid place-items-center rounded-full text-[13px] font-extrabold tabular-nums transition-all duration-300 ease-pw border-2 border-ink ${on ? "h-11 w-11 bg-pink text-[15px] text-white shadow-[3px_3px_0_0_var(--pw-ink)]" : i < day ? "h-8 w-8 bg-yellow text-ink group-hover:h-9 group-hover:w-9" : "h-8 w-8 bg-white text-ink group-hover:h-9 group-hover:w-9 group-hover:bg-yellow"}`}>{i}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-10 text-[12px] font-extrabold uppercase tracking-[0.04em]">
            {PHASES.map((s, i) => (
              <button key={s.label} type="button" tabIndex={-1} onClick={() => take(s.from)} style={{ gridColumn: `span ${s.to - s.from + 1}` }}
                className={`truncate border-t-[3px] pt-3 text-center transition-colors duration-300 ${phase === i ? "border-ink text-white" : "border-ink/30 text-ink/70 hover:text-ink"}`}>
                <span className={i === 0 || i === 3 ? "hidden sm:inline" : ""}>{s.short}</span>
              </button>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-[14px] font-bold">Pick a day to watch that day’s work. Indicative schedule: the guarantee is the dispatch on day {LAST}.</p>
            <button type="button" onClick={replay} className="btn btn-yellow !min-h-11 !px-5 !py-2.5 !text-[13px]">
              <RotateCcw size={15} strokeWidth={2.4} aria-hidden /> Play the 9 days
            </button>
          </div>
        </div>

        <dl data-reveal="stagger" className="mt-16 grid gap-5 md:grid-cols-3">
          {RULES.map((r, i) => (
            <div key={r.title} className={`stamp p-6 md:p-7 ${["", "md:rotate-[0.6deg]", "md:-rotate-[0.6deg]"][i]}`}>
              <dt className="pw-h4">{r.title}</dt>
              <dd className="mt-3 text-[16px] font-semibold leading-[1.55] text-fg2">{r.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
