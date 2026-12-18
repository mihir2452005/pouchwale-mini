"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowRight, Sparkle } from "lucide-react";
import PouchAnchor from "@/components/three/PouchAnchor";
import { gsap, useGSAP } from "@/animations/gsap";
import { DEFAULT_CONFIG, productOf } from "@/lib/catalog";
import { scrollToId } from "@/components/layout/SmoothScroll";
import GuaranteeSeal from "./GuaranteeSeal";
import { useContent, useFill, useNames } from "@/content/SiteProvider";

/**
 * Taglines that take turns under the headline (all of them stay readable to screen readers),
 * one at a time, wiping in on a white stamp; holds still on the first one when motion is reduced.
 * The lines come from Admin → Website content → Slide 1.
 */
function Taglines() {
  const fill = useFill();
  const TAGLINES = useContent().hero.taglines.map(s => fill(s)).filter(Boolean);
  const still = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (still) return;
    const t = setInterval(() => setI(n => (n + 1) % Math.max(1, TAGLINES.length)), 3200);
    return () => clearInterval(t);
  }, [still, TAGLINES.length]);
  if (!TAGLINES.length) return null;
  return (
    <div className="mt-[min(16px,2svh)] max-w-[560px] sm:mt-[min(28px,3svh)]">
      <ul className="sr-only">{TAGLINES.map(t => <li key={t}>{t}</li>)}</ul>
      <div aria-hidden className="loud-card relative flex min-h-[min(68px,9svh)] items-center overflow-hidden !bg-white px-4 pb-3.5 pt-2.5 sm:min-h-[64px] sm:pb-3 sm:px-5 sm:py-3">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={i} initial={{ y: 26, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -26, opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.34, 1.56, 0.64, 1] }}
            className="text-[15px] font-extrabold leading-[1.3] text-ink sm:text-[18px] md:text-[20px]">
            {TAGLINES[i % TAGLINES.length]}
          </motion.p>
        </AnimatePresence>
        <span className="absolute bottom-0 left-0 h-[4px] bg-pink" style={{ width: `${((i % TAGLINES.length + 1) / TAGLINES.length) * 100}%`, transition: "width 360ms cubic-bezier(0.2,0.8,0.2,1)" }} />
      </div>
    </div>
  );
}

/** In-page link that glides to a slide. */
const glide = (id: string) => (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  scrollToId(id);
  history.replaceState(null, "", `#${id}`);
};

/**
 * Black ticker that runs right to left forever, a yellow star between each fact (Admin → Website content → Slide 1).
 * Two copies of the row slide by one copy's width, so the loop has no seam. Holds still when motion is reduced.
 */
function Ticker({ facts }: { facts: string[] }) {
  if (!facts.length) return null;
  const row = (copy: number) => (
    <ul aria-hidden={copy > 0 || undefined} className="flex shrink-0 items-center">
      {facts.map((f, k) => (
        <li key={k} className="flex items-center whitespace-nowrap">
          <span className="loud-caps px-5 text-[13px] text-white sm:px-7 sm:text-[16px]">{f}</span>
          <Sparkle size={18} strokeWidth={0} fill="currentColor" aria-hidden className="shrink-0 text-yellow" />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="hero-ticker relative shrink-0 overflow-hidden border-t-2 border-ink bg-ink py-2.5 sm:py-3.5">
      <div className="pw-marquee flex w-max">{row(0)}{row(1)}</div>
    </div>
  );
}

/**
 * Slide 1, the intro, in the loud brand look: blue field, white capital headline, taglines that take turns,
 * the live 3D pouch on an orange blob, and a black ticker of facts along the foot. It fits one screen.
 */
export default function Hero() {
  const root = useRef<HTMLElement>(null);
  // the 3D pouch stays out of sight until the entrance reaches it (straight away when motion is reduced)
  const [pouchIn, setPouchIn] = useState(() => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const choice = { finish: DEFAULT_CONFIG.finish, size: DEFAULT_CONFIG.size };
  const product = { ...productOf("standup-zipper"), ...useNames().product("standup-zipper") };
  const fill = useFill();
  const { hero } = useContent();
  const FACTS = hero.ticker.map(s => fill(s)).filter(Boolean);

  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      // entrance: chip, headline lines and copy pop in, the blob grows and the pouch steps onto it
      const tl = gsap.timeline();
      tl
        .from(".hero-kicker", { y: 16, autoAlpha: 0, duration: 0.36, ease: "back.out(1.7)" })
        .from(".hero-title > span", { y: 44, autoAlpha: 0, duration: 0.5, stagger: 0.07, ease: "back.out(1.5)" }, 0.08)
        .from(".hero-copy > *", { y: 20, autoAlpha: 0, duration: 0.45, stagger: 0.08, ease: "power3.out" }, 0.45)
        .from(".hero-blob", { scale: 0, duration: 0.6, ease: "back.out(1.6)" }, 0.2)
        .call(() => setPouchIn(true), undefined, 0.55)
        .from(".hero-seal", { scale: 0, rotate: -50, autoAlpha: 0, duration: 0.7, ease: "back.out(1.8)" }, 0.35)
        .from(".hero-tag", { scale: 0, autoAlpha: 0, duration: 0.36, stagger: 0.1, ease: "back.out(2)" }, 0.7)
        .from(".hero-ticker", { yPercent: 100, duration: 0.5, ease: "power3.out" }, 0.3);
    });
  }, { scope: root });

  return (
    // exactly one screen tall under the header; everything inside scales with the screen height
    <section id="intro" ref={root} className="loud relative flex h-[calc(100svh-78px)] min-h-[520px] flex-col overflow-hidden bg-blue text-ink">
      <ul className="sr-only">{FACTS.map((f, k) => <li key={k}>{f}</li>)}</ul>

      <div className="container-pw grid min-h-0 flex-1 content-center items-center gap-[min(12px,1.5svh)] py-[min(20px,2.5svh)] sm:gap-12 sm:py-[min(48px,4svh)] min-[961px]:grid-cols-[1.05fr_1fr] lg:gap-16">
        <div className="min-w-0">
          <p className="hero-kicker loud-chip bg-yellow max-sm:[@media(max-height:740px)]:hidden">{fill(hero.kicker)}</p>
          <h1 className="hero-title loud-display mt-[min(14px,1.8svh)] text-[clamp(30px,5.4svh,44px)] text-white max-sm:[@media(max-height:740px)]:mt-0 sm:mt-[min(20px,2svh)] sm:text-[clamp(40px,min(6.67vw,10svh),96px)]">
            <span className="block">{hero.line1}</span>
            <span className="max-sm:inline sm:block">{hero.line2} </span>
            <span className="max-sm:inline sm:block">
              {hero.stamp && <span className="pw-stamp mr-[0.24em] inline-block rounded-lg bg-yellow px-[0.22em] pt-[0.04em] align-[0.24em] text-[0.56em] leading-[1.2] text-ink">{hero.stamp}</span>}{hero.line3}
            </span>
          </h1>
          <div className="hero-copy">
            <Taglines />
            <p className="mt-[min(24px,2.6svh)] hidden max-w-[520px] text-[19px] font-bold leading-[1.45] text-white sm:block md:text-[20px] [@media(max-height:760px)]:hidden">
              {fill(hero.copy)}
            </p>
            <div className="mt-[min(16px,2svh)] grid gap-2.5 sm:mt-[min(32px,3.5svh)] sm:flex sm:flex-wrap sm:items-center sm:gap-x-[18px] sm:gap-y-4">
              <a href="#order" onClick={glide("order")} className="loud-btn loud-btn-pop max-sm:justify-center">{hero.ctaPrimary} <ArrowRight size={18} strokeWidth={2.4} aria-hidden className="pw-nudge" /></a>
              <a href="#sample-kit" onClick={glide("sample-kit")} className="loud-btn loud-btn-orange max-sm:justify-center">{hero.ctaSecondary} <ArrowDown size={16} strokeWidth={2.4} aria-hidden className="pw-dip" /></a>
            </div>
          </div>
        </div>

        {/* on one-column screens the pouch and the guarantee sticker come first */}
        <div className="min-w-0 max-[960px]:order-first">
          <figure className="relative h-[min(240px,27svh)] sm:h-[min(430px,52svh)]">
            <div aria-hidden className="absolute left-1/2 top-[4%] aspect-[1.1] h-[92%] max-w-full -translate-x-1/2">
              <div className="hero-blob pw-blob h-full w-full bg-orange" />
            </div>
            <PouchAnchor actor="lead" zipper={product.zipper} finish={choice.finish} size={choice.size} hidden={!pouchIn} fit={0.7} rotY={0.32} turn={0}
              label={fill(hero.previewLabel, { product: product.name })} className="absolute inset-0" />
            <figcaption className="hero-tag loud-chip absolute left-0 top-0 bg-white max-sm:!px-2.5 max-sm:!py-1 max-sm:!text-[10px]">{hero.previewTag}</figcaption>
            {/* the guarantee: a seal in the top-right corner, clear of the pouch */}
            <div className="hero-seal absolute right-0 top-0 z-40 w-[30%] max-w-[110px] rotate-[8deg] sm:-right-2 sm:-top-2 sm:w-[32%] sm:max-w-[170px] lg:-right-4 lg:max-w-[180px]">
              <GuaranteeSeal className="block h-auto w-full" />
            </div>
          </figure>
        </div>
      </div>

      <Ticker facts={FACTS} />
    </section>
  );
}
