"use client";

import { useRef, type MouseEvent } from "react";
import { ArrowDown, ArrowRight, Sparkle } from "lucide-react";
import PouchAnchor from "@/components/three/PouchAnchor";
import { gsap, useGSAP } from "@/animations/gsap";
import { DEFAULT_CONFIG, productOf } from "@/lib/catalog";
import { scrollToId } from "@/components/layout/SmoothScroll";
import GuaranteeSeal from "./GuaranteeSeal";
import { useContent, useFill, useNames } from "@/content/SiteProvider";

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
    <div data-move="hero.ticker" className="hero-ticker relative shrink-0 overflow-hidden border-t-2 border-ink bg-ink py-2.5 sm:py-3.5">
      <div className="pw-marquee flex w-max">{row(0)}{row(1)}</div>
    </div>
  );
}

/**
 * Slide 1, the intro, in the loud brand look: blue field, white capital headline, the live 3D pouch, large, on an orange blob, and a black ticker of facts along the foot. It fits one screen.
 */
export default function Hero() {
  const root = useRef<HTMLElement>(null);
  const choice = { finish: DEFAULT_CONFIG.finish, size: DEFAULT_CONFIG.size };
  const product = { ...productOf("standup-zipper"), ...useNames().product("standup-zipper") };
  const fill = useFill();
  const { hero } = useContent();
  const FACTS = hero.ticker.map(s => fill(s)).filter(Boolean);

  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      // entrance: chip, headline lines and copy pop in, the blob grows behind the pouch
      const tl = gsap.timeline();
      tl
        .from(".hero-kicker", { y: 16, autoAlpha: 0, duration: 0.36, ease: "back.out(1.7)" })
        .from(".hero-title > span:not(.hero-kicker)", { y: 44, autoAlpha: 0, duration: 0.5, stagger: 0.07, ease: "back.out(1.5)" }, 0.08)
        .from(".hero-copy > *", { y: 20, autoAlpha: 0, duration: 0.45, stagger: 0.08, ease: "power3.out" }, 0.45)
        .from(".hero-blob", { scale: 0, duration: 0.6, ease: "back.out(1.6)" }, 0.2)
        .from(".hero-seal", { scale: 0, rotate: -50, autoAlpha: 0, duration: 0.7, ease: "back.out(1.8)" }, 0.35)
        .from(".hero-ticker", { yPercent: 100, duration: 0.5, ease: "power3.out" }, 0.3);
    });
  }, { scope: root });

  return (
    // one screen tall under the header, scaled with the screen height; it grows when its content needs more room
    <section id="intro" ref={root} className="loud relative flex min-h-[calc(calc(100*var(--svh))-var(--header-h))] flex-col overflow-clip bg-blue text-ink">
      <ul className="sr-only">{FACTS.map((f, k) => <li key={k}>{f}</li>)}</ul>

      <div className="container-pw grid flex-1 content-center items-center gap-[min(12px,calc(1.5*var(--svh)))] py-[min(20px,calc(2.5*var(--svh)))] sm:gap-8 min-[961px]:gap-12 sm:py-[min(48px,calc(4*var(--svh)))] side:grid-cols-2 side:gap-4 side:py-3 min-[961px]:grid-cols-[1fr_1.1fr] lg:gap-16">
        <div className="min-w-0">
          {/* the small label is part of the headline, so search engines read "Custom printed pouches" in the H1;
              on short phones it is kept for them and screen readers but not shown */}
          <h1 className="hero-title loud-display text-[clamp(30px,calc(5.4*var(--svh)),44px)] text-white sm:text-[clamp(40px,min(6.67vw,calc(10*var(--svh))),96px)] side:text-[34px] max-sm:!leading-[1.04]">
            <span data-move="hero.kicker" data-edit="hero.kicker" className="hero-kicker loud-chip mb-[min(14px,calc(1.8*var(--svh)))] block bg-yellow [font-family:var(--font-mulish),system-ui,sans-serif] max-sm:h740:sr-only side:sr-only sm:mb-[min(20px,calc(2*var(--svh)))]">{fill(hero.kicker)}</span>
            <span data-move="hero.line1" data-edit="hero.line1" className="block">{hero.line1}</span>
            <span data-move="hero.line2" className="max-sm:inline sm:block"><span data-edit="hero.line2">{hero.line2}</span> </span>
            <span data-move="hero.line3" className="max-sm:inline sm:block">
              {hero.stamp && <span data-move="hero.stamp" data-edit="hero.stamp" className="pw-stamp mr-[0.18em] inline-block rounded-[0.14em] bg-yellow px-[0.16em] pt-[0.03em] align-[0.05em] text-[0.84em] leading-[1.12] text-ink">{hero.stamp}</span>}<span data-edit="hero.line3">{hero.line3}</span>
            </span>
          </h1>
          <div className="hero-copy">
            <p data-move="hero.copy" data-edit="hero.copy" className="mt-[min(28px,calc(3*var(--svh)))] hidden max-w-[520px] text-[19px] font-bold leading-[1.45] text-white sm:block md:text-[20px] min-[961px]:h680:text-[18px] max-[1100px]:h680:hidden max-[960px]:h760:hidden">
              {fill(hero.copy)}
            </p>
            <div className="mt-[min(16px,calc(2*var(--svh)))] grid gap-2.5 sm:mt-[min(32px,calc(3.5*var(--svh)))] side:mt-3 side:gap-y-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-x-[18px] sm:gap-y-4">
              <a href="#order" onClick={glide("order")} data-move="hero.ctaPrimary" className="loud-btn loud-btn-pop side:!min-h-11 max-sm:justify-center"><span data-edit="hero.ctaPrimary">{hero.ctaPrimary}</span> <ArrowRight size={18} strokeWidth={2.4} aria-hidden className="pw-nudge" /></a>
              <a href="#sample-kit" onClick={glide("sample-kit")} data-move="hero.ctaSecondary" className="loud-btn loud-btn-orange max-[319px]:!px-3 side:!min-h-11 max-sm:justify-center"><span data-edit="hero.ctaSecondary">{hero.ctaSecondary}</span> <ArrowDown size={16} strokeWidth={2.4} aria-hidden className="pw-dip" /></a>
            </div>
          </div>
        </div>

        {/* on one-column screens the pouch and the guarantee sticker come first */}
        <div className="min-w-0 max-[960px]:order-first min-[961px]:self-start">
          {/* the pouch sits behind the guarantee seal, lifted towards the top-right corner; it grows with the screen height */}
          <figure data-move="hero.pouch" className="relative h-[min(330px,calc(38*var(--svh)))] max-sm:h500:h-[calc(30*var(--svh))] sm:max-[960px]:h-[min(460px,calc(39*var(--svh)))] side:!h-[calc(56*var(--svh))] min-[961px]:h-[min(540px,calc(58*var(--svh)))] min-[961px]:-mt-6 min-[961px]:left-[6%] lg:h-[min(620px,calc(66*var(--svh)))]">
            <div aria-hidden className="absolute left-1/2 top-1/2 aspect-[1.05] h-[92%] max-w-full -translate-x-1/2 -translate-y-1/2">
              <div data-move="hero.blob" className="hero-blob pw-blob h-full w-full bg-orange" />
            </div>
            <PouchAnchor actor="lead" zipper={product.zipper} finish={choice.finish} size={choice.size} fit={0.92} rotY={-0.32} turn={0}
              label={fill(hero.previewLabel, { product: product.name })} className="absolute inset-0" />
            {/* the guarantee seal is the star of the slide: large, in front of the pouch's top-left corner; it grows with the screen height */}
            <div data-move="hero.seal" className="hero-seal absolute -left-[2%] -top-[4%] z-40 w-[46%] max-w-[min(200px,calc(24*var(--svh)))] sm:max-w-[min(280px,calc(30*var(--svh)))] min-[961px]:-left-[14%] min-[961px]:top-0 min-[961px]:w-[52%] min-[961px]:max-w-[min(330px,calc(40*var(--svh)))] lg:max-w-[min(360px,calc(42*var(--svh)))]">
              <GuaranteeSeal className="block h-auto w-full" />
            </div>
          </figure>
        </div>
      </div>

      <Ticker facts={FACTS} />
    </section>
  );
}
