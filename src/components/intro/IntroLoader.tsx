"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Logo from "@/components/ui/Logo";
import { lockScroll, scrollToTop } from "@/components/layout/SmoothScroll";
import { INTRO_DONE, INTRO_SEEN_KEY } from "./keys";
import { LITE_TOTAL, STEPS, TOTAL, stepAt } from "./born";

const BornScene = dynamic(() => import("./BornScene"), { ssr: false });

/**
 * The first-visit intro: "a pouch is born". An inline script in <head> adds `html.intro` before first paint when this
 * visitor has not seen it yet (or the address has ?intro), so the home page never flashes underneath.
 *  - film: a flat printed film folds, seals, zips and stands up as a pouch in real-time 3D (BornScene, its own chunk);
 *          the camera then pushes into the pouch and the page opens through it
 *  - lite: a zipper closing across the screen, for devices without WebGL, Save-Data or reduced motion
 * About four seconds. Skip and Esc work from the first frame. Seen once, never forced again.
 */

type Mode = "off" | "film" | "lite";
let decided: Mode | undefined;
let forced = false;

function canRun3D() {
  try {
    const c = document.createElement("canvas");
    if (!(c.getContext("webgl2") || c.getContext("webgl"))) return false;
  } catch { return false; }
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  return !nav.connection?.saveData;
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
const EASE = [0.22, 1, 0.36, 1] as const;
const LITE_TEETH = 31;

export default function IntroLoader() {
  const decidedMode = useSyncExternalStore(noSubscribe, decide, () => "pending" as const);
  const [slow, setSlow] = useState(false);
  const [ready, setReady] = useState(false);
  const [fonts, setFonts] = useState(false);
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const leaving = useRef(false);
  const clock = useRef(0);
  const paused = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const flood = useRef<HTMLDivElement>(null);
  const teeth = useRef<(HTMLSpanElement | null)[]>([]);

  const active = decidedMode === "film" || decidedMode === "lite";
  const mode = decidedMode === "film" && slow ? "lite" : decidedMode;
  const playing = active && fonts && (mode === "lite" || ready);
  const total = mode === "lite" ? LITE_TOTAL : TOTAL;

  const onReady = useCallback(() => setReady(true), []);

  const finish = useCallback(() => {
    document.documentElement.classList.remove("intro");
    lockScroll(false);
    setDone(true);
    requestAnimationFrame(() => ScrollTrigger.refresh());
  }, []);

  /** the page opens through the middle of the screen, as if the camera had passed through the pouch */
  const leave = useCallback((fast: boolean) => {
    if (leaving.current || !root.current) return;
    leaving.current = true;
    const el = root.current;
    const reach = Math.hypot(window.innerWidth, window.innerHeight) / 2 + 8;
    const hole = { r: 0 };
    const cut = () => {
      const m = `radial-gradient(circle at 50% 50%, transparent ${hole.r}px, #000 ${hole.r + 2}px)`;
      el.style.maskImage = m;
      el.style.setProperty("-webkit-mask-image", m);
    };
    scrollToTop();
    window.dispatchEvent(new Event(INTRO_DONE));
    gsap.to(hole, { r: reach, duration: fast ? 0.6 : 0.9, ease: "power3.inOut", onUpdate: cut, onComplete: finish });
  }, [finish]);

  // remember the visit, hold the page still, wire up Esc, wait for fonts (the artwork on the film is drawn with them)
  useEffect(() => {
    if (!active) return;
    try { localStorage.setItem(INTRO_SEEN_KEY, "1"); } catch {}
    lockScroll(true);
    let alive = true;
    document.fonts.ready.then(() => { if (alive) setFonts(true); });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") leave(true); };
    window.addEventListener("keydown", onKey);
    return () => { alive = false; window.removeEventListener("keydown", onKey); };
  }, [active, leave]);

  // 3D did not come up in time: play the light version rather than keep anyone waiting
  useEffect(() => {
    if (decidedMode !== "film" || ready || slow || forced) return;
    const id = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(id);
  }, [decidedMode, ready, slow]);

  // the one clock
  useEffect(() => {
    if (!playing || done) return;
    let last = -1;
    if (process.env.NODE_ENV !== "production") {
      // dev only: lets checks jump to any second of the intro
      Object.assign(window, { __intro: { seek: (t: number) => { clock.current = t; }, pause: (p: boolean) => { paused.current = p; } } });
    }
    const tick = (_time: number, deltaMs: number) => {
      if (!paused.current) clock.current = Math.min(total, clock.current + Math.min(deltaMs, 250) / 1000);
      const t = clock.current;
      if (mode === "film") {
        const i = stepAt(t);
        if (i !== last) { last = i; setStep(i); }
        // the pouch's yellow floods the screen just as the camera reaches it
        if (flood.current) flood.current.style.opacity = String(Math.min(1, Math.max(0, (t - (TOTAL - 0.22)) / 0.2)));
      } else {
        const closed = (t / (LITE_TOTAL - 0.5)) * LITE_TEETH;
        teeth.current.forEach((el, j) => { if (el) el.dataset.shut = j < closed ? "1" : "0"; });
      }
      if (bar.current) bar.current.style.transform = `scaleX(${t / total})`;
      if (t >= total && !paused.current) leave(false);
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [playing, done, leave, mode, total]);

  if (decidedMode === "off" || done) return null;

  const last = step === STEPS.length - 1;

  return (
    <div id="pw-intro" ref={root} role="dialog" aria-modal="true" aria-label="Pouchwale Mini intro: a printed film becomes a pouch"
      className="fixed inset-0 z-[100] flex-col bg-yellow-tint text-ink">
      <div className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-4 px-5 md:h-20 md:px-8">
        <Logo alt="Pouchwale Mini" className="h-8 md:h-10" preload />
        <button type="button" onClick={() => leave(true)} autoFocus className="btn btn-yellow shrink-0 !min-h-11 !px-5 !py-2.5 !text-[13px]">
          Skip <span className="hidden text-[12px] font-bold opacity-50 md:inline">Esc</span>
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        {mode === "film" && fonts && <BornScene clock={clock} onReady={onReady} className="absolute inset-0" />}

        {mode === "lite" && (
          <div className="absolute inset-0 grid content-center justify-items-center gap-8 px-5 text-center">
            <p className="h-display max-w-[16ch] text-[40px] md:text-[72px]">Custom pouches, <span className="text-pink-shade">zipped and ready.</span></p>
            <div aria-hidden className="flex w-full max-w-[560px] items-center justify-between">
              {Array.from({ length: LITE_TEETH }, (_, j) => (
                <span key={j} ref={el => { teeth.current[j] = el; }} data-shut="0"
                  className="h-5 w-[6px] rounded-full bg-ink/25 transition-all duration-200 data-[shut=1]:h-3 data-[shut=1]:bg-pink" />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="relative z-20 shrink-0 px-5 pb-6 md:px-8 md:pb-8">
        <div className="mx-auto flex max-w-[1240px] items-end justify-between gap-6">
          <div className="min-h-[96px] md:min-h-[132px]">
            <p className="eyebrow flex items-center gap-3"><span aria-hidden className="h-px w-10" />{mode === "lite" ? "Pouchwale Mini" : "How a pouch is born"}</p>
            {mode === "film" && (
              <div className="mt-3 overflow-hidden pb-2">
                {/* remounts per step and rises in; no exit phase, so a slow frame can never leave it blank */}
                <motion.p key={playing ? step : "wait"} initial={{ y: "100%" }} animate={{ y: 0 }} transition={{ duration: 0.45, ease: EASE }}
                  className={`h-display text-[52px] md:text-[88px] ${last ? "text-pink-shade" : ""}`}>
                  {STEPS[step].word}
                </motion.p>
              </div>
            )}
            {mode === "lite" && <p className="mt-3 text-[18px] font-semibold">Dispatched in 9 working days — or your money back.</p>}
          </div>
          {mode === "film" && (
            <p className="hidden pb-3 text-right text-[14px] font-semibold tabular-nums text-fg2 sm:block">
              {last && <motion.span initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.15, ease: EASE }}
                className="mb-2 block text-[16px] text-ink">Dispatched in 9 working days — or your money back.</motion.span>}
              <span className="text-ink">{String(step + 1).padStart(2, "0")}</span> / {String(STEPS.length).padStart(2, "0")}
            </p>
          )}
        </div>
        <span className="mx-auto mt-4 block h-[6px] max-w-[1240px] overflow-hidden rounded-full border-2 border-ink bg-white">
          <span ref={bar} className="block h-full origin-left scale-x-0 bg-pink" />
        </span>
      </div>

      <div ref={flood} aria-hidden className="pointer-events-none absolute inset-0 z-30 bg-yellow opacity-0" />
    </div>
  );
}
