"use client";

import Link from "next/link";
import { ArrowGo, Roll } from "@/components/ui/Hover";
import { useReveals } from "@/animations/gsap";
import { useContent } from "@/content/SiteProvider";

export default function FinalCta() {
  const scope = useReveals<HTMLElement>();
  const { finalCta: c } = useContent();
  return (
    <section ref={scope} className="border-t-2 border-ink bg-yellow py-24 md:py-32">
      <div className="container-pw text-center">
        <h2 data-reveal="lines" className="pw-mega mx-auto max-w-[14ch]">
          <span className="line-mask"><span>{c.heading1}</span></span>
          <span className="line-mask"><span>{c.heading2}</span></span>
        </h2>
        <p data-reveal="text" className="lead mx-auto mt-6 max-w-[40ch]">{c.intro}</p>
        <div data-reveal="pop" className="mt-12 flex flex-wrap items-center justify-center gap-6">
          <Link href="/order" className="btn btn-pink btn-pop"><Roll>{c.button}</Roll> <ArrowGo /></Link>
          <Link href="/#sizes" className="link-action">{c.link}</Link>
        </div>
      </div>
    </section>
  );
}
