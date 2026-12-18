"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowRight, Sparkle } from "lucide-react";
import PouchAnchor from "@/components/three/PouchAnchor";
import DigitRoll from "@/components/pricing/DigitRoll";
import { gsap, useGSAP } from "@/animations/gsap";
import { DEFAULT_CONFIG, productOf } from "@/lib/catalog";
import { scrollToId } from "@/components/layout/SmoothScroll";
import GuaranteeSeal from "./GuaranteeSeal";

/** Taglines that take turns under the headline (all of them stay readable to screen readers). */
const TAGLINES = [
  "Start at 500 pouches — not 50,000.",
  "Printed, sealed and dispatched in 9 working days.",
  "Dispatched late? You get 100% of your money back.",
  "Matte or gloss. Zipper or not. Your call.",
  "Aapka brand. Aapka pouch. Bas 500 se shuru.",
];

/** One tagline at a time, wiping in on a white stamp; holds still on the first one when motion is reduced. */
function Taglines() {
  const still = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (still) return;
    const t = setInterval(() => setI(n => (n + 1) % TAGLINES.length), 3200);
    return () => clearInterval(t);
  }, [still]);
  return (
    <div className="mt-4 max-w-[560px] sm:mt-7">
      <ul className="sr-only">{TAGLINES.map(t => <li key={t}>{t}</li>)}</ul>
      <div aria-hidden className="loud-card relative flex min-h-[58px] items-center overflow-hidden !bg-white px-4 py-2.5 sm:min-h-[64px] sm:px-5 sm:py-3">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={i} initial={{ y: 26, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -26, opacity: 0 }}
            transition={{ duration: 0.32, ease: [0.34, 1.56, 0.64, 1] }}
            className="text-[15px] font-extrabold leading-[1.3] text-ink sm:text-[18px] md:text-[20px]">
            {TAGLINES[i]}
          </motion.p>
        </AnimatePresence>
        <span className="absolute bottom-0 left-0 h-[4px] bg-pink" style={{ width: `${((i + 1) / TAGLINES.length) * 100}%`, transition: "width 360ms cubic-bezier(0.2,0.8,0.2,1)" }} />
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

const FACTS = [
  { value: "500", label: "Pieces minimum" },
  { value: "9", label: "Working days to dispatch" },
  { value: "2", label: "Finishes: matte or gloss" },
];

/**
 * Slide 1, the intro, in the loud brand look: blue field, white capital headline, taglines that take turns,
 * the three facts on a yellow strip across the top, and the live 3D pouch on a pink blob.
 */
export default function Hero() {
  const root = useRef<HTMLElement>(null);
  // the 3D pouch stays out of sight until the entrance reaches it (straight away when motion is reduced)
  const [pouchIn, setPouchIn] = useState(() => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const choice = { finish: DEFAULT_CONFIG.finish, size: DEFAULT_CONFIG.size };
  const product = productOf("standup-zipper");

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
        .from(".hero-tag, .hero-spark", { scale: 0, autoAlpha: 0, duration: 0.36, stagger: 0.1, ease: "back.out(2)" }, 0.7);

      // each fact rolls in from 0; the left column travels longest, so the number settles right to left
      gsap.utils.toArray<HTMLElement>(".hero-facts .digits-row", root.current).forEach((row, k) => {
        const cols = gsap.utils.toArray<HTMLElement>(".digit", row);
        tl.fromTo(cols, { "--d": 0 }, {
          "--d": (i: number) => Number(cols[i].dataset.d), duration: (i: number) => 1.1 + (cols.length - 1 - i) * 0.18, ease: "power3.out",
        }, 0.15 + k * 0.08);
      });
    });
  }, { scope: root });

  return (
    <section id="intro" ref={root} className="loud relative flex min-h-[calc(100svh-78px)] flex-col overflow-hidden bg-blue text-ink">
      {/* the three facts lead the page */}
      <div className="border-b-2 border-ink bg-yellow">
        <dl className="hero-facts container-pw grid grid-cols-3 gap-x-3 py-3 sm:gap-x-8 sm:py-4">
          {FACTS.map(f => (
            <div key={f.label} className="flex flex-col-reverse justify-end gap-1 sm:flex-row-reverse sm:items-center sm:justify-start sm:gap-4">
              <dt className="loud-caps max-w-[190px] text-[11px] leading-[1.2] sm:text-[16px] sm:leading-[1.15] md:text-[18px]">{f.label}</dt>
              <dd className="loud-display text-[34px] sm:text-[48px] md:text-[60px]"><DigitRoll value={f.value} /></dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="container-pw grid flex-1 items-center gap-3 pb-4 pt-5 sm:gap-12 sm:pb-12 sm:pt-12 md:pb-14 md:pt-16 min-[961px]:grid-cols-[1.05fr_1fr] lg:gap-16">
        <div className="min-w-0">
          <p className="hero-kicker loud-chip bg-yellow">Pouchwale Mini · Custom printed pouches</p>
          <h1 className="hero-title loud-display mt-3.5 text-[44px] text-white sm:mt-5 sm:text-[clamp(48px,6.67vw,96px)]">
            <span className="block">Mini runs.</span>
            <span className="max-sm:inline sm:block">Mighty </span>
            <span className="max-sm:inline sm:block">
              <span className="pw-stamp mr-[0.24em] inline-block rounded-lg bg-yellow px-[0.22em] pt-[0.04em] align-[0.24em] text-[0.56em] leading-[1.2] text-ink">Shelf</span>moments.
            </span>
          </h1>
          <div className="hero-copy">
            <Taglines />
            <p className="mt-6 hidden max-w-[520px] text-[19px] font-bold leading-[1.45] text-white sm:block md:text-[20px]">
              Your own printed stand-up pouches in short runs — so your brand looks shelf-ready from its very first batch.
            </p>
            <div className="mt-4 grid gap-2.5 sm:mt-8 sm:flex sm:flex-wrap sm:items-center sm:gap-x-[18px] sm:gap-y-4">
              <a href="#order" onClick={glide("order")} className="loud-btn loud-btn-pop max-sm:justify-center">Order your pouch <ArrowRight size={18} strokeWidth={2.4} aria-hidden className="pw-nudge" /></a>
              <a href="#sample-kit" onClick={glide("sample-kit")} className="loud-btn loud-btn-outline max-sm:justify-center">Get a free sample kit <ArrowDown size={16} strokeWidth={2.4} aria-hidden className="pw-dip" /></a>
            </div>
          </div>
        </div>

        {/* on one-column screens the pouch and the guarantee sticker come first */}
        <div className="min-w-0 max-[960px]:order-first">
          <figure className="relative h-[240px] sm:h-[430px]">
            <div aria-hidden className="absolute left-1/2 top-2 h-[220px] w-[min(250px,100%)] -translate-x-1/2 sm:top-3.5 sm:h-[400px] sm:w-[min(430px,100%)]">
              <div className="hero-blob pw-blob h-full w-full bg-orange" />
            </div>
            <PouchAnchor actor="lead" zipper={product.zipper} finish={choice.finish} size={choice.size} hidden={!pouchIn} fit={0.7} rotY={0.32} turn={0}
              label={`Illustrative 3D preview of the ${product.name}`} className="absolute inset-0" />
            <figcaption className="hero-tag loud-chip absolute left-0 top-0 bg-white max-sm:!px-2.5 max-sm:!py-1 max-sm:!text-[10px]">Illustrative 3D preview</figcaption>
            {/* the guarantee, front and centre: stamped over the pouch, above the 3D stage */}
            <div className="hero-seal absolute -bottom-3 -left-1 z-40 w-[64%] max-w-[250px] -rotate-[8deg] sm:-bottom-10 sm:-left-8 sm:w-[66%] sm:max-w-[380px] lg:-left-8 lg:max-w-[440px]">
              <GuaranteeSeal className="block h-auto w-full" />
            </div>
            <span aria-hidden className="hero-spark absolute right-[8%] top-[30px] text-yellow sm:right-[22%] sm:top-[52px]">
              <Sparkle size={34} strokeWidth={1.6} stroke="#111111" fill="currentColor" className="pw-twinkle" />
            </span>
          </figure>
        </div>
      </div>

    </section>
  );
}
