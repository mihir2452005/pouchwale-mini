"use client";

import Link from "next/link";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus } from "lucide-react";
import { COMPANY } from "@/lib/catalog";
import { FAQ } from "@/lib/faq";
import { useReveals } from "@/animations/gsap";


export default function Faq() {
  const scope = useReveals<HTMLElement>();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section ref={scope} className="bg-white py-16 md:py-24">
      <div className="container-pw grid gap-12 lg:grid-cols-[1fr_2fr] lg:gap-16">
        <aside data-reveal className="lg:sticky lg:top-[128px] lg:self-start">
          <h2 className="pw-h2">Common questions</h2>
          <p className="mt-4 max-w-[36ch] text-[16px] font-medium leading-[1.6] text-fg2">Not here? Call us or leave your number — a person from the Mini team gets back to you.</p>
          <div className="mt-6 flex flex-col items-start gap-4">
            <Link href="/contact" className="btn btn-yellow">Contact us</Link>
            <a href={COMPANY.phoneHref} className="link-action">Call {COMPANY.phone}</a>
          </div>
        </aside>

        <ul data-reveal="stagger" className="border-t border-line">
          {FAQ.map(([q, a], i) => {
            const on = open === i;
            return (
              <li key={q} className="border-b-2 border-ink/10">
                <button className="group flex w-full items-center justify-between gap-6 py-6 text-left" onClick={() => setOpen(on ? null : i)} aria-expanded={on}>
                  <span className="text-[18px] font-bold leading-snug group-hover:underline group-hover:underline-offset-4 md:text-[20px]">{q}</span>
                  <motion.span animate={{ rotate: on ? 45 : 0 }} transition={{ type: "spring", stiffness: 500, damping: 28 }}
                    className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line transition-colors ${on ? "bg-pink text-white" : "bg-white"}`}>
                    <Plus size={16} strokeWidth={3} />
                  </motion.span>
                </button>
                <AnimatePresence initial={false}>
                  {on && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
                      <p className="max-w-[62ch] pb-6 pr-14 text-[16px] font-medium leading-[1.7] text-fg2">{a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
