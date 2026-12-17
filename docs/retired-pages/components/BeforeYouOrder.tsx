"use client";

import Link from "next/link";
import { FIRST_QUESTIONS } from "@/lib/faq";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import { useReveals } from "@/animations/gsap";

/** The three questions brands ask first, answered before the final call to action. */
export default function BeforeYouOrder() {
  const scope = useReveals<HTMLElement>();
  return (
    <section ref={scope} className="border-t border-line bg-white py-24 md:py-32">
      <div className="container-pw grid gap-12 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
        <div className="lg:sticky lg:top-[128px] lg:self-start">
          <h2 data-reveal="lines" className="pw-h1">
            <span className="line-mask"><span>Before</span></span>
            <span className="line-mask"><span>you order.</span></span>
          </h2>
          <p data-reveal="text" className="lead mt-6 max-w-[30ch]">What most brands want to know first, answered straight.</p>
          <Link data-reveal href="/help" className="btn btn-outline mt-8"><Roll>Every answer</Roll> <ArrowGo /></Link>
        </div>
        <ol data-reveal="toss-each" className="grid border-t border-line">
          {FIRST_QUESTIONS.map(([q, a], i) => (
            <li key={q} className="grid gap-4 border-b border-line py-8 md:grid-cols-[72px_1fr]">
              <span aria-hidden className="h-display text-[48px] leading-none text-pink-shade">{String(i + 1).padStart(2, "0")}</span>
              <div>
                <h3 className="pw-h4">{q}</h3>
                <p className="mt-3 text-[16px] font-medium leading-[1.6] text-fg2">{a}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
