"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowDown, ArrowRight, Sparkle } from "lucide-react";
import PouchAnchor from "@/components/three/PouchAnchor";
import DigitRoll from "@/components/pricing/DigitRoll";
import { gsap, useGSAP } from "@/animations/gsap";
import { INTRO_DONE } from "@/components/intro/keys";
import { DEFAULT_CONFIG, productOf } from "@/lib/catalog";
import QuickConfig, { type QuickChoice } from "./QuickConfig";
import WaveRibbon from "./WaveRibbon";

const FACTS = [
  { value: "500", label: "Pieces minimum" },
  { value: "9", label: "Working days to dispatch" },
  { value: "2", label: "Finishes: matte or gloss" },
];

/**
 * Home hero in the loud brand look: blue field, white capital headline, the live 3D pouch on a pink blob with the
 * quick configurator under it, a ribbon of pouches riding a yellow wave, and the three facts on yellow.
 */
export default function Hero() {
  const root = useRef<HTMLElement>(null);
  // the 3D pouch stays out of sight until the entrance reaches it (straight away when motion is reduced)
  const [pouchIn, setPouchIn] = useState(() => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [choice, setChoice] = useState<QuickChoice>({ product: "standup-zipper", finish: DEFAULT_CONFIG.finish, size: DEFAULT_CONFIG.size });
  const product = productOf(choice.product);

  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      // entrance: chip, headline lines and copy pop in, the blob grows and the pouch steps onto it.
      // If the intro is playing, wait for it to hand over.
      const waiting = document.documentElement.classList.contains("intro");
      const tl = gsap.timeline({ paused: waiting });
      if (waiting) window.addEventListener(INTRO_DONE, () => tl.play(), { once: true });
      tl
        .from(".hero-kicker", { y: 16, autoAlpha: 0, duration: 0.36, ease: "back.out(1.7)" })
        .from(".hero-title > span", { y: 44, autoAlpha: 0, duration: 0.5, stagger: 0.07, ease: "back.out(1.5)" }, 0.08)
        .from(".hero-copy > *", { y: 20, autoAlpha: 0, duration: 0.45, stagger: 0.08, ease: "power3.out" }, 0.45)
        .from(".hero-blob", { scale: 0, duration: 0.6, ease: "back.out(1.6)" }, 0.2)
        .call(() => setPouchIn(true), undefined, 0.55)
        .from(".hero-tag, .hero-spark", { scale: 0, autoAlpha: 0, duration: 0.36, stagger: 0.1, ease: "back.out(2)" }, 0.7)
        .from(".hero-config", { y: 32, autoAlpha: 0, duration: 0.5, ease: "back.out(1.4)" }, 0.8);

      // each fact rolls in from 0; the left column travels longest, so the number settles right to left
      gsap.utils.toArray<HTMLElement>(".hero-facts .digits-row", root.current).forEach((row, k) => {
        const cols = gsap.utils.toArray<HTMLElement>(".digit", row);
        tl.fromTo(cols, { "--d": 0 }, {
          "--d": (i: number) => Number(cols[i].dataset.d), duration: (i: number) => 1.1 + (cols.length - 1 - i) * 0.18, ease: "power3.out",
        }, 0.9 + k * 0.08);
      });
    });
  }, { scope: root });

  return (
    <section id="top" ref={root} className="loud relative overflow-hidden bg-blue text-ink">
      <div className="container-pw grid items-center gap-12 pb-12 pt-12 md:pb-14 md:pt-[72px] min-[961px]:grid-cols-[1.05fr_1fr] lg:gap-16">
        <div className="min-w-0">
          <p className="hero-kicker loud-chip bg-yellow">Custom printed stand-up pouches</p>
          <h1 className="hero-title loud-display mt-5 text-[clamp(48px,6.67vw,96px)] text-white">
            <span className="block">Packaging</span>
            <span className="block">that moves</span>
            <span className="block">
              <span className="pw-stamp mr-[0.24em] inline-block rounded-lg bg-yellow px-[0.22em] pt-[0.04em] align-[0.24em] text-[0.56em] leading-[1.2] text-ink">Your</span>brand
            </span>
            <span className="block">forward.</span>
          </h1>
          <div className="hero-copy">
            <p className="mt-7 max-w-[520px] text-[19px] font-bold leading-[1.45] text-white md:text-[20px]">
              Design your pouch, get instant pricing and bring your packaging to life.
              We dispatch in 9 working days — or you get your money back.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-[18px] gap-y-4">
              <Link href="/order" className="loud-btn loud-btn-pop">Create your pouch <ArrowRight size={18} strokeWidth={2.4} aria-hidden className="pw-nudge" /></Link>
              <a href="#products" className="loud-btn loud-btn-outline">Explore products <ArrowDown size={16} strokeWidth={2.4} aria-hidden className="pw-dip" /></a>
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <figure className="relative h-[380px] sm:h-[430px]">
            <div aria-hidden className="absolute left-1/2 top-3.5 h-[350px] w-[min(430px,100%)] -translate-x-1/2 sm:h-[400px]">
              <div className="hero-blob pw-blob h-full w-full bg-pink" />
            </div>
            <PouchAnchor actor="lead" zipper={product.zipper} finish={choice.finish} size={choice.size} hidden={!pouchIn} fit={0.7} rotY={0.32} turn={0}
              label={`Illustrative 3D preview of the ${product.name}`} className="absolute inset-0" />
            <figcaption className="hero-tag loud-chip absolute left-0 top-0 bg-white">Illustrative 3D preview</figcaption>
            <span aria-hidden className="hero-spark absolute right-[14%] top-[52px] text-yellow sm:right-[22%]">
              <Sparkle size={34} strokeWidth={1.6} stroke="#111111" fill="currentColor" className="pw-twinkle" />
            </span>
          </figure>
          <div className="hero-config relative z-10 mx-1 -mt-9 sm:mx-4">
            <QuickConfig value={choice} onChange={setChoice} />
          </div>
        </div>
      </div>

      <WaveRibbon />

      <div className="border-b-2 border-ink bg-yellow">
        <dl className="hero-facts container-pw grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-8 gap-y-6 pb-[52px] pt-2">
          {FACTS.map(f => (
            <div key={f.label} className="flex flex-row-reverse items-center justify-end gap-4">
              <dt className="loud-caps max-w-[190px] text-[18px] leading-[1.15] md:text-[20px]">{f.label}</dt>
              <dd className="loud-display text-[60px] md:text-[72px]"><DigitRoll value={f.value} /></dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
