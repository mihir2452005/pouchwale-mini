"use client";

import { useRef } from "react";
import { gsap, useGSAP, useReveals } from "@/animations/gsap";

const FACTS = [
  { title: "From 500 pieces", body: "Test a launch without filling a warehouse." },
  { title: "9 working days", body: "Dispatched on time, or your money back." },
  { title: "Edge to edge", body: "Your artwork, printed across the whole pouch." },
  { title: "Open all night", body: "Order online, any time. Reorder in one click." },
];

const CERTS = ["GMP", "ISO 9001 (Bureau Veritas)", "ISO 14001", "ISO 45001", "EcoVadis Silver 2024", "SAP"];


export default function AboutBody() {
  const scope = useReveals<HTMLElement>();
  const words = useRef<HTMLParagraphElement>(null);

  // statement lights up word by word as you scroll through it
  useGSAP(() => {
    gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(".ab-word", { opacity: 0.15 }, {
        opacity: 1, stagger: 0.1, ease: "none",
        scrollTrigger: { trigger: words.current, start: "top 80%", end: "bottom 45%", scrub: true },
      });
    });
  }, { scope: words });

  const statement = "Big brands get big runs. Emerging brands get waiting lists. We built Pouchwale Mini so every brand dreaming big can order shelf-ready pouches online — small quantities, honest prices, and a dispatch date you can hold us to.";

  return (
    <section ref={scope} className="bg-white py-16 md:py-24">
      <div className="container-pw">
        <p ref={words} className="max-w-[28ch] font-display text-[30px] font-black leading-[1.1] md:text-[48px]">
          {statement.split(" ").map((w, i) => <span key={i} className="ab-word inline-block pr-[0.25em]">{w}</span>)}
        </p>

        <h2 data-reveal className="eyebrow mt-24 text-fg2">Why brands pick us</h2>
        <dl data-reveal="stagger" className="mt-6 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {FACTS.map(f => (
            <div key={f.title} className="border-t border-line pt-6">
              <dt className="pw-h3">{f.title}</dt>
              <dd className="mt-3 text-[16px] font-medium leading-[1.6] text-fg2">{f.body}</dd>
            </div>
          ))}
        </dl>

        <div data-reveal className="mt-16 grid gap-4 border-t-2 border-ink/10 pt-8 md:grid-cols-[200px_1fr]">
          <h2 className="eyebrow text-fg2">Certifications</h2>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[16px] font-bold">
            {CERTS.map(c => <li key={c}>{c}</li>)}
          </ul>
        </div>

      </div>
    </section>
  );
}
