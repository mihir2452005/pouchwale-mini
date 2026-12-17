"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { DOCS } from "./docs";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Privacy, cookies and terms on one page. The tab is part of the address (?doc=terms), so each policy can be linked. */
export default function LegalTabs() {
  const want = useSearchParams().get("doc");
  const doc = DOCS.find(d => d.id === want) ?? DOCS[0];

  return (
    <>
    <div className="border-b-2 border-ink bg-orange">
      <div className="container-pw pb-10 pt-12 md:pb-12 md:pt-16">
        <p className="chip !bg-yellow">Legal</p>
        <h1 className="pw-mega mt-5 max-w-[14ch] text-white">The <span className="text-yellow">small print,</span> in plain words.</h1>
      </div>
    </div>
    <section className="container-pw pb-24 pt-10 md:pt-12">
      <div className="flex flex-wrap items-center gap-4">
        <nav aria-label="Policies" className="inline-flex rounded-full border-2 border-ink bg-yellow-tint p-[3px]">
          {DOCS.map(d => {
            const on = d.id === doc.id;
            return (
              <Link key={d.id} href={`/legal?doc=${d.id}`} scroll={false} replace aria-current={on ? "page" : undefined}
                className={`relative rounded-full px-5 py-3 text-[13px] font-extrabold uppercase tracking-[0.04em] transition-colors duration-200 ${on ? "text-white" : "text-ink hover:text-pink-shade"}`}>
                {on && <motion.span layoutId="legal-tab" transition={{ type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-0 rounded-full bg-ink" />}
                <span className="relative">{d.label}</span>
              </Link>
            );
          })}
        </nav>
        <p className="chip !bg-yellow">Draft — pending legal review</p>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={doc.id} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}
          className="mt-12 grid gap-8 lg:grid-cols-[1fr_2fr] lg:gap-16">
          <div className="lg:sticky lg:top-[104px] lg:self-start">
            <h2 className="pw-h2">{doc.title}</h2>
            <p className="lead mt-4 max-w-[36ch]">{doc.intro}</p>
          </div>
          <div className="border-t-2 border-ink">
            {doc.sections.map((s, i) => (
              <section key={s.title} className="grid gap-3 border-b-2 border-ink py-7 sm:grid-cols-[56px_1fr]">
                <span aria-hidden className="h-display text-[28px] leading-none text-pink-shade">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h3 className="pw-h4">{s.title}</h3>
                  <div className="mt-3 max-w-[64ch] space-y-3 text-[16px] font-medium leading-[1.7] text-fg2">{s.body}</div>
                </div>
              </section>
            ))}
          </div>
        </motion.div>
      </AnimatePresence>
    </section>
    </>
  );
}
