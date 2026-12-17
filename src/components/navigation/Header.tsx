"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Menu, ShoppingBag, User, X } from "lucide-react";
import { LEGAL, SECTION_IDS, sectionsFrom } from "@/lib/nav";
import { useContent } from "@/content/SiteProvider";
import { useCart } from "@/store/cart";
import { openCart } from "@/store/ui";
import Logo from "@/components/ui/Logo";
import LegalLink from "@/components/legal/LegalLink";
import { lockScroll, scrollToId } from "@/components/layout/SmoothScroll";

const EASE = [0.22, 1, 0.36, 1] as const;
const round = "loud-round";

/**
 * The menu bar, in the loud brand look: a white bar with an ink rule under it. Every link is a section of the home page, so one click glides there;
 * an underline marks the section you are reading. The cart opens as a drawer instead of a page.
 */
export default function Header() {
  const { items, ready } = useCart();
  const path = usePathname();
  const home = path === "/";
  const { nav } = useContent();
  const SECTIONS = sectionsFrom(nav);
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
      for (const e of entries) if (e.isIntersecting) setSeen(e.target.id === "top" ? null : e.target.id);
    }, { rootMargin: "-40% 0px -55% 0px" });
    for (const id of ["top", ...SECTION_IDS]) {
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

  return (
    <header className="loud fixed inset-x-0 top-0 z-50 border-b-2 border-ink bg-white">
      <div ref={root} className="container-pw relative">
        <div className="flex h-[76px] items-center gap-6">
          <Link href="/" aria-label="Pouchwale Mini home" className="shrink-0"><Logo className="h-9 sm:h-10" preload /></Link>

          <nav className="hidden min-w-0 flex-1 items-center justify-center gap-[26px] min-[1100px]:flex" aria-label="Sections">
            {SECTIONS.map(([id, label]) => {
              const on = active === id;
              return (
                <Link key={id} href={`/#${id}`} onClick={jump(id)} aria-current={on ? "location" : undefined}
                  className="loud-caps group relative whitespace-nowrap py-3 text-[13px] leading-5 text-ink">
                  {label}
                  {on
                    ? <motion.span layoutId="pill-here" transition={{ type: "spring", stiffness: 380, damping: 34 }} className="absolute inset-x-0 bottom-1.5 h-[3px] rounded-full bg-pink" />
                    : <span aria-hidden className="absolute inset-x-0 bottom-1.5 h-0.5 origin-left scale-x-0 bg-ink transition-transform duration-200 group-hover:scale-x-100" />}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2.5">
            <Link href="/account" aria-label="Account: orders and tracking" className={`${round} hidden sm:grid`}><User size={20} strokeWidth={2.4} aria-hidden /></Link>
            <button type="button" onClick={openCart} aria-label={`Open cart, ${count} ${count === 1 ? "item" : "items"}`} className={`${round} relative`}>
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
            <Link href="/order" className="loud-btn loud-btn-ink hidden md:inline-flex">{nav.cta}</Link>
            <button ref={toggle} type="button" onClick={() => setOpenOn(open ? null : path)} aria-expanded={open} aria-controls="site-menu"
              aria-label={open ? "Close menu" : "Menu"} className={`${round} min-[1100px]:hidden ${open ? "!bg-ink !text-white" : ""}`}>
              {open ? <X size={20} strokeWidth={2.4} aria-hidden /> : <Menu size={20} strokeWidth={2.4} aria-hidden />}
            </button>
          </div>
        </div>

        <AnimatePresence>
          {open && (
            <motion.nav id="site-menu" aria-label="Site" data-lenis-prevent
              initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="loud-card absolute inset-x-5 top-[calc(100%+12px)] max-h-[calc(100dvh-112px)] origin-top overflow-y-auto overscroll-contain p-6 md:inset-x-8 min-[1100px]:hidden">
              <ul>
                {SECTIONS.map(([id, label], i) => (
                  <motion.li key={id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 * i, duration: 0.3, ease: EASE }}
                    className="border-b-2 border-ink/15">
                    <Link href={`/#${id}`} onClick={jump(id)} className="flex items-center justify-between py-3.5">
                      <span className={`loud-display text-[28px] ${active === id ? "text-pink-shade" : ""}`}>{label}</span>
                      <ArrowRight size={18} strokeWidth={2.4} aria-hidden />
                    </Link>
                  </motion.li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/order" className="loud-btn loud-btn-pop">{nav.cta}</Link>
                <Link href="/account" className="loud-btn loud-btn-outline">Orders &amp; tracking</Link>
              </div>
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-[14px] font-semibold text-fg2">
                {LEGAL.map(([doc, label]) => <li key={doc}><LegalLink doc={doc} className="link-line">{label}</LegalLink></li>)}
              </ul>
            </motion.nav>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
