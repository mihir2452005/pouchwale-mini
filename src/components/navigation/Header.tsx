"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Menu, ShoppingBag, UserRound, X } from "lucide-react";
import { LEGAL, SECTIONS } from "@/lib/nav";
import { useCart } from "@/store/cart";
import { openCart } from "@/store/ui";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";
import { lockScroll, scrollToId } from "@/components/layout/SmoothScroll";
import { useContent, useFill } from "@/content/SiteProvider";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * The menu bar, laid out like the main Pouchwale site's header.
 *  Pink, so it never blends into the blue intro below it.
 *  - Desktop: a pink bar with the white logo, section links, a yellow "Free samples" ticket, your orders and the cart.
 *  - Phone: a yellow pill in the pink bar with the menu, logo, orders and cart; the menu drops down from it.
 * Every link is one of the three slides, so one click glides there; an underline marks the section you are reading.
 */
export default function Header() {
  const { items, ready } = useCart();
  const { nav, legal } = useContent();
  const fill = useFill();
  // menu labels and policy names from Admin → Website content
  const sectionLabel = (id: string) => ({ intro: nav.intro, "sample-kit": nav.sampleKit, order: nav.order } as Record<string, string>)[id] ?? id;
  const legalLabel = (doc: string) => ({ privacy: legal.privacyLabel, cookies: legal.cookiesLabel, terms: legal.termsLabel } as Record<string, string>)[doc] ?? doc;
  const path = usePathname();
  const home = path === "/";
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // the menu is only "open" for the path it was opened on, so it closes itself on navigation
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const [seen, setSeen] = useState<string | null>(null);
  const active = home ? seen : null;

  // which home section sits around the middle of the screen
  useEffect(() => {
    if (!home) return;
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) setSeen(e.target.id);
    }, { rootMargin: "-40% 0px -55% 0px" });
    for (const id of SECTIONS.map(s => s[0])) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [home]);

  // open menu: page holds still, Escape or a click outside closes it
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpenOn(null);
      toggle.current?.focus();
    };
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpenOn(null); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    lockScroll(true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      lockScroll(false);
    };
  }, [open]);

  // on the home page a section link glides instead of jumping; from any other page it is a normal link to /#id
  const jump = (id: string) => (e: MouseEvent) => {
    setOpenOn(null);
    if (!home || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    lockScroll(false);
    scrollToId(id);
    history.replaceState(null, "", `#${id}`);
  };

  const count = ready ? items.length : 0;

  const cart = (
    <button type="button" onClick={openCart} aria-label={fill(count === 1 ? nav.cartOne : nav.cartMany, { count })}
      className="relative grid h-10 w-10 place-items-center rounded-full border-2 border-ink bg-white text-ink transition-colors hover:bg-yellow min-[860px]:h-11 min-[860px]:w-11">
      <ShoppingBag size={20} strokeWidth={2.4} aria-hidden />
      <AnimatePresence>
        {count > 0 && (
          <motion.span key={count} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ duration: 0.25, ease: EASE }}
            className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-ink bg-pink px-1 text-[11px] font-extrabold leading-none text-white">
            {count}
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
  const orders = (tone: string) => (
    <Link href="/#checkout" onClick={jump("checkout")} aria-label={nav.ordersLabel} className={`grid h-11 w-11 place-items-center rounded-full transition-colors ${tone}`}>
      <UserRound size={22} strokeWidth={2.4} aria-hidden />
    </Link>
  );

  return (
    <header className="loud">
      {/* top bar */}
      <div className="fixed inset-x-0 top-0 z-50 border-b-2 border-ink bg-pink">
        <div className="container-pw flex h-[76px] items-center gap-6">
          <Link href="/" aria-label={nav.homeLabel} className="hidden shrink-0 min-[860px]:block">
            <Logo onColor className="h-10" tag="text-[11px] px-2 py-[3px]" preload />
          </Link>

          <nav className="hidden min-w-0 flex-1 items-center justify-end gap-[30px] min-[860px]:flex" aria-label="Sections">
            {/* the free sample kit has its own ticket button, so it is not repeated here */}
            {SECTIONS.filter(([id]) => id !== "sample-kit").map(([id]) => {
              const label = sectionLabel(id);
              const on = active === id;
              return (
                <Link key={id} href={`/#${id}`} onClick={jump(id)} aria-current={on ? "location" : undefined}
                  className="loud-caps group relative whitespace-nowrap py-3 text-[14px] leading-5 text-ink">
                  {label}
                  {on
                    ? <motion.span layoutId="pill-here" transition={{ type: "spring", stiffness: 380, damping: 34 }} className="absolute inset-x-0 bottom-1.5 h-[3px] rounded-full bg-ink" />
                    : <span aria-hidden className="absolute inset-x-0 bottom-1.5 h-0.5 origin-left scale-x-0 bg-ink transition-transform duration-200 group-hover:scale-x-100" />}
                </Link>
              );
            })}
          </nav>

          <div className="ml-2 hidden shrink-0 items-center gap-3 min-[860px]:flex">
            <Link href="/#sample-kit" onClick={jump("sample-kit")} className="pw-ticket">{nav.freeSamples}</Link>
            {orders("text-ink hover:bg-white/30")}
            {cart}
          </div>

          {/* phones: one yellow pill with the menu, the logo, your orders and the cart */}
          <div ref={root} className="relative flex-1 min-[860px]:hidden">
            <div className="grid h-[56px] grid-cols-[1fr_auto_1fr] items-center rounded-full border-2 border-ink bg-yellow px-2 shadow-[3px_3px_0_0_var(--pw-ink)]">
              <button ref={toggle} type="button" onClick={() => setOpenOn(open ? null : path)} aria-expanded={open} aria-controls="site-menu"
                aria-label={open ? nav.menuClose : nav.menuOpen} className={`grid h-11 w-11 place-items-center justify-self-start rounded-full transition-colors ${open ? "bg-ink text-white" : "text-ink hover:bg-yellow-shade"}`}>
                {open ? <X size={22} strokeWidth={2.6} aria-hidden /> : <Menu size={24} strokeWidth={2.6} aria-hidden />}
              </button>
              <Link href="/" aria-label={nav.homeLabel}><Logo className="h-8 min-[380px]:h-9" tag="text-[10px] px-1.5 py-[2px]" pull="-ml-3" preload /></Link>
              <div className="flex items-center gap-1 justify-self-end">
                {orders("text-ink hover:bg-yellow-shade")}
                {cart}
              </div>
            </div>

            <AnimatePresence>
              {open && (
                <motion.nav id="site-menu" aria-label="Site" data-lenis-prevent
                  initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }}
                  transition={{ duration: 0.3, ease: EASE }}
                  className="loud-card absolute inset-x-0 top-[calc(100%+12px)] max-h-[calc(100dvh-112px)] origin-top overflow-y-auto overscroll-contain p-6">
                  <ul>
                    {SECTIONS.map(([id], i) => (
                      <motion.li key={id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 * i, duration: 0.3, ease: EASE }}
                        className="border-b-2 border-ink/15">
                        <Link href={`/#${id}`} onClick={jump(id)} className="flex items-center justify-between py-3.5">
                          <span className={`loud-display text-[28px] ${active === id ? "text-pink-shade" : ""}`}>{sectionLabel(id)}</span>
                          <ArrowRight size={18} strokeWidth={2.4} aria-hidden />
                        </Link>
                      </motion.li>
                    ))}
                  </ul>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link href="/#order" onClick={jump("order")} className="loud-btn loud-btn-pop">{nav.orderNow}</Link>
                    <Link href="/#sample-kit" onClick={jump("sample-kit")} className="loud-btn loud-btn-orange">{nav.freeKit}</Link>
                  </div>
                  <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[14px] font-semibold text-fg2">
                    {LEGAL.map(([doc]) => <li key={doc}><LegalLink doc={doc} className="link-line">{legalLabel(doc)}</LegalLink></li>)}
                  </ul>
                </motion.nav>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

    </header>
  );
}
