"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, Search, X } from "lucide-react";
import { useReveals } from "@/animations/gsap";
import { useContent, useFill } from "@/content/SiteProvider";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Wraps every place the search words appear, so the eye lands on the match. */
function mark(text: string, query: string): ReactNode {
  if (!query) return text;
  const safe = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.split(new RegExp(`(${safe})`, "ig")).map((part, i) =>
    i % 2 ? <mark key={i} className="rounded-[4px] bg-yellow px-0.5 font-extrabold text-ink">{part}</mark> : part);
}

/** Every question on one screen: type to filter as you go, or narrow by topic. */
export default function Faq() {
  const scope = useReveals<HTMLElement>();
  const { faq: c } = useContent();
  const fill = useFill();
  // [question, answer, topic], with company and catalog details filled in
  const FAQ = c.questions.filter(x => x.q.trim()).map(x => [fill(x.q), fill(x.a), x.topic] as const);
  const TOPICS = [{ id: "all", name: "All" }, ...c.topics.filter(t => t.id && FAQ.some(f => f[2] === t.id))];
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<string>("all");
  const [picked, setPicked] = useState<string | null>(FAQ[0]?.[0] ?? null);

  const q = query.trim();
  const needle = q.toLowerCase();
  const list = FAQ.filter(([question, answer, t]) =>
    (topic === "all" || t === topic) && (!needle || question.toLowerCase().includes(needle) || answer.toLowerCase().includes(needle)));
  const countOf = (id: string) => (id === "all" ? FAQ.length : FAQ.filter(f => f[2] === id).length);

  return (
    <section id="faq" ref={scope} className="border-t-2 border-ink bg-white py-24 md:py-32">
      <div className="container-pw grid gap-12 lg:grid-cols-[1fr_1.5fr] lg:gap-16">
        <div className="lg:sticky lg:top-[104px] lg:self-start">
          <p data-reveal className="eyebrow flex items-center gap-3 text-fg2"><span aria-hidden className="h-px w-10 bg-ink/40" />{c.eyebrow}</p>
          <h2 data-reveal="lines" className="pw-h1 mt-6">
            <span className="line-mask"><span>{c.heading1}</span></span>
            <span className="line-mask"><span className="text-pink-shade">{c.heading2}</span></span>
          </h2>

          <div data-reveal className="mt-8">
            <label htmlFor="faq-search" className="sr-only">Search the questions</label>
            <div className="relative">
              <Search size={18} strokeWidth={2.2} aria-hidden className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-fg2" />
              <input id="faq-search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Try “refund”, “artwork” or “OTP”"
                autoComplete="off" className="field !rounded-full !pl-12 !pr-12 shadow-[4px_4px_0_0_var(--pw-ink)] focus:shadow-[4px_4px_0_0_var(--pw-ink),0_0_0_3px_var(--pw-pink)] [&::-webkit-search-cancel-button]:hidden" />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-fg2 transition-colors hover:bg-yellow hover:text-ink">
                  <X size={16} strokeWidth={2.4} aria-hidden />
                </button>
              )}
            </div>
            <div role="group" aria-label="Topic" className="mt-4 flex flex-wrap gap-2">
              {TOPICS.map(t => {
                const on = topic === t.id;
                return (
                  <button key={t.id} type="button" aria-pressed={on} onClick={() => setTopic(t.id)}
                    className={`rounded-full border-2 border-ink px-4 py-2 text-[13px] font-extrabold uppercase tracking-[0.04em] transition-colors duration-200 ${on ? "bg-ink text-white" : "bg-white text-ink hover:bg-yellow"}`}>
                    {t.name} <span className={`tabular-nums ${on ? "text-white/60" : "text-fg2"}`}>{countOf(t.id)}</span>
                  </button>
                );
              })}
            </div>
            <p aria-live="polite" className="meta mt-4">
              {list.length === FAQ.length ? `${FAQ.length} questions` : `${list.length} of ${FAQ.length} questions`}{q && ` match “${q}”`}
            </p>
          </div>
        </div>

        <div data-reveal>
          <ul className="border-t-2 border-ink">
            <AnimatePresence initial={false}>
              {list.map(([question, answer]) => {
                // a search that leaves one answer shows it straight away
                const on = picked === question || (!!needle && list.length === 1);
                return (
                  <motion.li key={question} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                    transition={{ duration: 0.25, ease: EASE }} className="border-b-2 border-ink">
                    <button type="button" aria-expanded={on} onClick={() => setPicked(on ? null : question)}
                      className="group flex w-full items-center justify-between gap-6 py-6 text-left">
                      <span className={`text-[18px] font-extrabold leading-snug transition-colors duration-200 md:text-[20px] ${on ? "" : "group-hover:text-pink-shade"}`}>{mark(question, q)}</span>
                      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition-all duration-300 ease-pw ${on ? "rotate-45 border-ink bg-pink text-white" : "border-ink bg-white group-hover:bg-yellow"}`}>
                        <Plus size={16} strokeWidth={2.4} aria-hidden />
                      </span>
                    </button>
                    <AnimatePresence initial={false}>
                      {on && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden">
                          <p className="max-w-[62ch] pb-7 pr-14 text-[16px] font-medium leading-[1.7] text-fg2">{mark(answer, q)}</p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>

          {list.length === 0 && (
            <div className="py-10">
              <p className="pw-h3">{c.emptyTitle}</p>
              <p className="mt-3 max-w-[44ch] text-[16px] font-medium leading-[1.6] text-fg2">{c.emptyBody}</p>
              <div className="mt-6 flex flex-wrap items-center gap-6">
                <a href="#contact" className="btn btn-ink">Ask us</a>
                <button type="button" className="link-action" onClick={() => { setQuery(""); setTopic("all"); }}>Show every question</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
