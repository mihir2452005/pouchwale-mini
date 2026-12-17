"use client";

import { useRef, type ReactNode } from "react";
import { gsap, riseHeadline, splitHeadline, useGSAP } from "@/animations/gsap";

const BG = { yellow: "bg-yellow", pink: "bg-pink", blue: "bg-blue", orange: "bg-orange" } as const;
/** headline colour per band: white on pink, blue and orange; ink on yellow */
const HEAD = { yellow: "text-ink", pink: "text-white", blue: "text-white", orange: "text-white" } as const;

/**
 * Page header.
 *  - "feature" (marketing pages): full-bleed colour block, wipes in, title lines rise.
 *  - "compact" (task pages: configure, checkout): a short colour band with an ink rule under it.
 */
export default function PageHero({ title, intro, color = "yellow", variant = "feature" }: {
  title: string[]; intro?: ReactNode; color?: keyof typeof BG; variant?: "feature" | "compact";
}) {
  const root = useRef<HTMLElement>(null);
  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      const tl = gsap.timeline();
      if (variant === "feature") {
        // marketing pages: colour block wipes down, then the title rises letter by letter
        tl.from(root.current, { clipPath: "inset(0 0 100% 0)", duration: 0.5, ease: "power4.inOut" })
          .add(riseHeadline(splitHeadline(".ph-line > span", root.current)), "-=0.15");
      } else {
        // task pages stay quick: whole lines rise
        tl.from(".ph-line > span", { yPercent: 110, duration: 0.6, stagger: 0.08, ease: "power4.out" });
      }
      tl.from(".ph-intro", { y: 16, autoAlpha: 0, duration: 0.4, ease: "power2.out" }, "-=0.3");
    });
  }, { scope: root });

  if (variant === "compact") {
    return (
      <section ref={root} className={`border-b-2 border-ink ${BG[color]}`}>
        <div className="container-pw pb-10 pt-12 md:pb-12 md:pt-16">
          <h1 className={`pw-mega ${HEAD[color]}`}>
            {title.map(l => <span key={l} className="ph-line line-mask"><span>{l}</span></span>)}
          </h1>
          {intro && <div className="ph-intro mt-5 max-w-[60ch] text-[18px] font-bold leading-[1.45] text-ink md:text-[20px]">{intro}</div>}
        </div>
      </section>
    );
  }

  return (
    <section ref={root} className={`border-b-2 border-ink ${BG[color]} pb-24 pt-16 md:pb-32 md:pt-24`}>
      <div className="container-pw">
        <h1 className={`pw-mega max-w-[14ch] ${HEAD[color]}`}>
          {title.map(l => <span key={l} className="ph-line line-mask"><span>{l}</span></span>)}
        </h1>
        {intro && <div className="ph-intro mt-8 max-w-[52ch] text-[20px] font-bold leading-[1.5]">{intro}</div>}
      </div>
    </section>
  );
}
