"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Logo from "@/components/ui/Logo";
import { lockScroll, scrollToTop } from "@/components/layout/SmoothScroll";
import { INTRO_DONE, INTRO_SEEN_KEY } from "./keys";
import { FINALE, STAGES, STEPS, TOTAL, dip, nodeFill, stageIndex } from "./timeline";

const IntroFilm = dynamic(() => import("./IntroFilm"), { ssr: false });


/**
 * The first-visit intro. An inline script in <head> adds `html.intro` before first paint when this
 * visitor has not seen it yet (or the URL has ?intro), so the homepage never flashes underneath.
 *  - film: real-time 3D (IntroFilm), loaded as its own chunk
 *  - lite: a typographic colour-block film for weak devices, no WebGL, Save-Data or reduced motion
 * Skip button and Esc work from the first frame. Seen once, never forced again.
 */

type Mode = "off" | "film" | "lite";
let decided: Mode | undefined;
let forced = false;

function canRun3D() {
  try {
    const c = document.createElement("canvas");
    if (!(c.getContext("webgl2") || c.getContext("webgl"))) return false;
  } catch { return false; }
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;
  if ((nav.deviceMemory ?? 8) < 4) return false;
  if ((nav.hardwareConcurrency ?? 8) <= 2) return false;
  return true;
}

function decide(): Mode {
  if (decided) return decided;
  if (!document.documentElement.classList.contains("intro")) return (decided = "off");
  const force = new URLSearchParams(location.search).get("intro");
  if (force === "film" || force === "lite") { forced = true; return (decided = force); }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return (decided = "lite");
  return (decided = canRun3D() ? "film" : "lite");
}
const noSubscribe = () => () => {};

/** the title card stays up at least this long (longer only while the 3D scene is still loading) */
const PREROLL_MS = 1400;

export default function IntroLoader() {
  const decidedMode = useSyncExternalStore(noSubscribe, decide, () => "pending" as const);
  const [slow, setSlow] = useState(false);
  const [ready, setReady] = useState(false);
  const [fonts, setFonts] = useState(false);
  const [prerolled, setPrerolled] = useState(false);
  const [stage, setStage] = useState(0);
  const [done, setDone] = useState(false);
  const leaving = useRef(false);
  const clock = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const fills = useRef<(HTMLSpanElement | null)[]>([]);
  const dipEl = useRef<HTMLDivElement>(null);

  const active = decidedMode === "film" || decidedMode === "lite";
  const mode = decidedMode === "film" && slow ? "lite" : decidedMode;
  const playing = active && prerolled && (mode === "lite" || ready);

  const onReady = useCallback(() => setReady(true), []);
  const onSlow = useCallback(() => { if (!forced) setSlow(true); }, []);
  const paused = useRef(false);

  const finish = useCallback(() => {
    document.documentElement.classList.remove("intro");
    lockScroll(false);
    setDone(true);
    requestAnimationFrame(() => ScrollTrigger.refresh());
  }, []);

  /** colour-block wipe in brand pink, then the overlay lifts away from the top and the page shows */
  const leave = useCallback((fast: boolean) => {
    if (leaving.current || !root.current) return;
    leaving.current = true;
    const el = root.current;
    gsap.timeline({ onComplete: finish })
      .to(el.querySelector(".intro-wipe"), { scaleY: 1, duration: fast ? 0.32 : 0.5, ease: "power4.inOut" })
      .add(() => { scrollToTop(); window.dispatchEvent(new Event(INTRO_DONE)); })
      .to(el, { clipPath: "inset(100% 0% 0% 0%)", duration: 0.6, ease: "power4.inOut" }, "+=0.05");
  }, [finish]);

  // remember the visit, lock the page, wire up Esc, wait for fonts (the film draws its own type)
  useEffect(() => {
    if (!active) return;
    try { localStorage.setItem(INTRO_SEEN_KEY, "1"); } catch {}
    lockScroll(true);
    let alive = true;
    document.fonts.ready.then(() => { if (alive) setFonts(true); });
    const id = setTimeout(() => setPrerolled(true), PREROLL_MS);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") leave(true); };
    window.addEventListener("keydown", onKey);
    return () => { alive = false; clearTimeout(id); window.removeEventListener("keydown", onKey); };
  }, [active, leave]);

  // 3D did not come up in time: switch to the light version rather than keep anyone waiting
  useEffect(() => {
    if (decidedMode !== "film" || ready || slow || forced) return;
    const id = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(id);
  }, [decidedMode, ready, slow]);

  // the one clock
  useEffect(() => {
    if (!playing || done) return;
    let last = -1;
    if (process.env.NODE_ENV !== "production") {
      // dev only: lets the headless checks jump to any second of the film
      Object.assign(window, { __intro: { seek: (t: number) => { clock.current = t; }, pause: (p: boolean) => { paused.current = p; } } });
    }
    const tick = (_time: number, deltaMs: number) => {
      if (!paused.current) clock.current = Math.min(TOTAL, clock.current + Math.min(deltaMs, 100) / 1000);
      const t = clock.current, i = stageIndex(t);
      if (i !== last) { last = i; setStage(i); }
      fills.current.forEach((f, j) => { if (f) f.style.transform = `scaleX(${nodeFill(j, t)})`; });
      // a short dip to black on every chapter change, so each day reads as its own scene
      if (dipEl.current) dipEl.current.style.opacity = mode === "film" ? String(dip(t)) : "0";
      if (t >= TOTAL - 0.85) leave(false);
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [playing, done, leave, mode]);

  if (decidedMode === "off" || done) return null;

  const s = STAGES[stage];
  const finale = stage === FINALE;
  const node = s.node;

  return (
    <div id="pw-intro" ref={root} role="dialog" aria-modal="true" aria-label="Pouchwale: from artwork approval to dispatch in 9 days"
      className="fixed inset-0 z-[100] flex-col bg-ink text-white">
      {/* top bar */}
      <div className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-4 px-5 md:h-20 md:px-8">
        <div className="flex min-w-0 items-center gap-4">
          <Logo onColor alt="PouchWale" className="h-8 shrink-0 md:h-10" preload />
          <p className="eyebrow hidden truncate text-white sm:block">Artwork to dispatch</p>
        </div>
        <button type="button" onClick={() => leave(true)} autoFocus className="btn btn-yellow shrink-0 !px-5 !py-3">
          Skip intro <span className="hidden text-[12px] font-bold opacity-60 md:inline">Esc</span>
        </button>
      </div>

      {/* film */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {mode === "film" && fonts && <IntroFilm clock={clock} onReady={onReady} onSlow={onSlow} adaptive={!forced} className="absolute inset-0" />}
        <div ref={dipEl} className="pointer-events-none absolute inset-0 z-[5] bg-black opacity-0" />
        {mode === "lite" && <LiteFilm card={!playing ? -1 : finale ? LITE.length - 1 : node} />}

        {/* pre-roll title card: covers loading time and states the promise */}
        <AnimatePresence>
          {!playing && (
            <motion.div key="preroll" exit={{ clipPath: "inset(0% 0% 100% 0%)" }} transition={{ duration: 0.6, ease: [0.76, 0, 0.24, 1] }}
              className="absolute inset-0 z-10 grid content-center bg-ink px-5 md:px-16">
              <div className="mx-auto w-full max-w-[1240px]">
                <h2 className="max-w-[18ch] font-display text-[40px] font-black uppercase leading-[0.95] text-white sm:text-[56px] lg:text-[80px]">
                  <motion.span className="block" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}>
                    Your artwork, approved.
                  </motion.span>
                  <motion.span className="mt-2 block text-yellow" initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.6, delay: 0.45, ease: [0.2, 0.8, 0.2, 1] }}>
                    Your pouches, dispatched in 9 days.
                  </motion.span>
                </h2>
                <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="mt-8 text-[16px] font-semibold text-white/70 md:text-[18px]">
                  {prerolled ? "Loading the factory floor…" : "A short film from our factory floor."}
                </motion.p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* captions and the day timeline */}
      <div className="relative z-20 shrink-0 px-5 pb-6 pt-5 md:px-8 md:pb-8 md:pt-6">
        <div className="mx-auto max-w-[1240px]">
          <div className="min-h-[76px] md:min-h-[92px]">
            {/* remounts per step and slides in; no exit phase, so a slow frame can never leave it blank */}
            <motion.div key={!playing ? "wait" : finale ? "finale" : node} initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}>
                <p className="eyebrow text-yellow">{finale ? "Day 9 · dispatched" : STEPS[node].days}</p>
                <p className={`mt-2 text-balance font-display font-black uppercase leading-[0.95] text-white ${finale ? "text-[22px] md:text-[36px]" : "text-[24px] md:text-[32px]"}`}>{s.title}</p>
                {s.line && <p className="mt-2 max-w-[56ch] text-balance text-[16px] font-extrabold leading-[1.5] text-yellow md:mt-3 md:text-[18px]">{s.line}</p>}
            </motion.div>
          </div>
          <ol className="mt-5 grid grid-cols-4 gap-1.5 md:gap-2" aria-label="Production steps">
            {STEPS.map(({ label: n }, j) => (
              <li key={n} aria-current={j === node ? "step" : undefined}>
                <span className="block h-1 overflow-hidden rounded-full bg-white/15">
                  <span ref={el => { fills.current[j] = el; }} className="block h-full origin-left bg-yellow" style={{ transform: "scaleX(0)" }} />
                </span>
                <span className={`mt-2 hidden text-[12px] font-extrabold uppercase tracking-[0.06em] transition-colors md:block ${j <= node && playing ? "text-white" : "text-white/40"}`}>{n}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="intro-wipe pointer-events-none absolute inset-0 z-30 origin-bottom scale-y-0 bg-pink" />
    </div>
  );
}

/* ------------------------------------------------------------ light version: colour-block wipes, one card per step */

/** one card per process step, plus the finale; both films follow the same clock */
const LITE = [
  ...STEPS.map((st, j) => ({ big: st.big, word: st.label, bg: ["bg-blue", "bg-yellow", "bg-orange", "bg-pink"][j] })),
  { big: "09", word: "Delivered", bg: "bg-yellow" },
];

function LiteFilm({ card }: { card: number }) {
  return (
    <div className="absolute inset-0 bg-ink">
      {LITE.slice(0, card + 1).map((l, j) => {
        const onYellow = l.bg === "bg-yellow";
        return (
          <motion.div key={j} initial={{ clipPath: "inset(0% 100% 0% 0%)" }} animate={{ clipPath: "inset(0% 0% 0% 0%)" }}
            transition={{ duration: 0.45, ease: [0.76, 0, 0.24, 1] }}
            className={`absolute inset-0 grid content-center ${l.bg} px-5 md:px-16 ${onYellow ? "text-ink" : "text-white"}`}>
            <div className="mx-auto w-full max-w-[1240px]">
              <p className="font-display text-[96px] font-black leading-[0.8] md:text-[220px]">{l.big}</p>
              <p className="mt-4 font-display text-[44px] font-black uppercase leading-[0.9] md:text-[96px]">{l.word}</p>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
