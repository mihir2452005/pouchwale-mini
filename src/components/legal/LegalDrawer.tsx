"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { lockScroll } from "@/components/layout/SmoothScroll";
import { useLegalDocs } from "./docs";
import { useContent } from "@/content/SiteProvider";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Privacy, cookies and terms in a panel that slides in over the current page, instead of a page of their own.
 * The open policy is part of the address, so each one can still be linked to and the back button closes it.
 */
export default function LegalDrawer() {
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const still = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const DOCS = useLegalDocs();
  const { legal } = useContent();
  const doc = DOCS.find(d => d.id === params.get("legal"));
  const open = !!doc;

  // closing drops ?legal (and the ?doc an old /legal address brings along) but keeps anything else in the address
  const close = () => {
    const rest = new URLSearchParams(params.toString());
    rest.delete("legal"); rest.delete("doc");
    const q = rest.toString();
    router.replace(q ? `${path}?${q}` : path, { scroll: false });
  };
  const closeRef = useRef(close);
  useEffect(() => { closeRef.current = close; });

  // while open: page holds still, Escape closes, focus stays inside and returns to where it came from
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    lockScroll(true);
    panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab" || !panel.current) return;
      const els = panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); lockScroll(false); before?.focus?.(); };
  }, [open]);

  return (
    <AnimatePresence>
      {doc && (
        <div className="fixed inset-0 z-[70]">
          <motion.div aria-hidden onClick={close} className="absolute inset-0 bg-ink/45"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} />
          <motion.div ref={panel} role="dialog" aria-modal="true" aria-labelledby="legal-title" data-scroll-box data-move="legal.panel"
            initial={still ? { opacity: 0 } : { x: "100%" }} animate={still ? { opacity: 1 } : { x: 0 }} exit={still ? { opacity: 0 } : { x: "100%" }}
            transition={{ duration: 0.45, ease: EASE }}
            className="absolute inset-y-0 right-0 flex w-full max-w-[640px] flex-col overflow-hidden border-l-[3px] border-ink bg-white sm:inset-y-3 sm:right-3 sm:rounded-[20px] sm:border-[3px] sm:shadow-[8px_8px_0_0_var(--pw-ink)]">
            <header className="border-b-2 border-ink bg-orange px-6 pb-5 pt-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  {legal.badge && <p className="chip !bg-yellow">{legal.badge}</p>}
                  <h2 id="legal-title" className="pw-h2 mt-4 text-white">{doc.title}</h2>
                </div>
                <button type="button" data-autofocus onClick={close} aria-label={legal.close} className="loud-round hover:!bg-ink hover:text-white">
                  <X size={20} strokeWidth={2.4} aria-hidden />
                </button>
              </div>
              <nav aria-label={legal.tabsLabel} className="mt-5 inline-flex rounded-full border-2 border-ink bg-yellow-tint p-[3px]">
                {DOCS.map(d => {
                  const on = d.id === doc.id;
                  return (
                    <Link key={d.id} href={`${path}?legal=${d.id}`} scroll={false} replace aria-current={on ? "page" : undefined}
                      className={`relative rounded-full px-4 py-2.5 text-[12px] font-extrabold uppercase tracking-[0.04em] transition-colors duration-200 sm:px-5 sm:text-[13px] ${on ? "text-white" : "text-ink hover:text-pink-shade"}`}>
                      {on && <motion.span layoutId="legal-tab" transition={{ type: "spring", stiffness: 420, damping: 36 }} className="absolute inset-0 rounded-full bg-ink" />}
                      <span className="relative">{d.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </header>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={doc.id} initial={{ y: 14, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -8, opacity: 0 }} transition={{ duration: 0.25, ease: EASE }}
                className="flex-1 overflow-y-auto overscroll-contain px-6 pb-10">
                <p className="lead pt-6">{doc.intro}</p>
                <div className="mt-6 border-t-2 border-ink">
                  {doc.sections.map((s, i) => (
                    <section key={s.title} className="grid gap-2 border-b-2 border-ink py-6 sm:grid-cols-[48px_1fr]">
                      <span aria-hidden className="h-display text-[26px] text-pink-shade">{String(i + 1).padStart(2, "0")}</span>
                      <div>
                        <h3 className="pw-h4">{s.title}</h3>
                        <div className="mt-3 space-y-3 text-[16px] font-medium leading-[1.7] text-fg2">{s.body}</div>
                      </div>
                    </section>
                  ))}
                </div>
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
