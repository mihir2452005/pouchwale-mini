"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type LocomotiveScroll from "locomotive-scroll";

gsap.registerPlugin(ScrollTrigger);

let loco: LocomotiveScroll | null = null;
export const scrollToTop = () => (loco ? loco.scrollTo(0, { immediate: true }) : window.scrollTo(0, 0));
/** glide to a page position: smooth scroll when it runs, a plain jump for reduced motion */
export const scrollToY = (y: number) => (loco ? loco.scrollTo(y, { duration: 1.1 }) : window.scrollTo(0, y));
/** glide to an element by id, leaving room for the floating menu. Returns false when there is no such element. */
export function scrollToId(id: string, immediate = false) {
  const el = document.getElementById(id);
  if (!el) return false;
  const y = Math.max(0, el.getBoundingClientRect().top + window.scrollY - 92);
  if (loco) loco.scrollTo(y, immediate ? { immediate: true } : { duration: 1.1 });
  else window.scrollTo(0, y);
  return true;
}
/** pause smooth scrolling while the intro film covers the page */
export const lockScroll = (on: boolean) => (on ? loco?.stop() : loco?.start());

/**
 * Locomotive Scroll v5 (Lenis inside) drives smooth scrolling.
 * Its render loop runs on the GSAP ticker so ScrollTrigger and the smooth scroll stay in lockstep.
 */
export default function SmoothScroll() {
  const pathname = usePathname();

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    document.documentElement.classList.add("motion-ok");
    let destroyed = false;

    import("locomotive-scroll").then(({ default: Loco }) => {
      if (destroyed) return;
      loco = new Loco({
        // a slightly heavier glide: lower lerp trails the wheel a little longer, the lower multiplier keeps long pages calm
        lenisOptions: { lerp: 0.08, smoothWheel: true, wheelMultiplier: 0.85 },
        scrollCallback: () => ScrollTrigger.update(),
        initCustomTicker: render => gsap.ticker.add(render),
        destroyCustomTicker: render => gsap.ticker.remove(render),
      });
      gsap.ticker.lagSmoothing(0);
      if (document.documentElement.classList.contains("intro")) loco.stop();
      if (process.env.NODE_ENV !== "production") Object.assign(window, { gsap, ScrollTrigger, loco }); // dev debugging only
      ScrollTrigger.refresh();
    });

    return () => {
      destroyed = true;
      loco?.destroy();
      loco = null;
    };
  }, []);

  // Content can change height after the triggers were measured (the 3D previews mount late, fonts swap),
  // which leaves every pin and scrub below it out of step. Re-measure whenever the page height changes.
  useEffect(() => {
    let last = document.body.offsetHeight, id = 0;
    const ro = new ResizeObserver(() => {
      const h = document.body.offsetHeight;
      if (h === last || id) return;
      last = h;
      id = requestAnimationFrame(() => { id = 0; ScrollTrigger.refresh(); last = document.body.offsetHeight; });
    });
    ro.observe(document.body);
    return () => { ro.disconnect(); cancelAnimationFrame(id); };
  }, []);

  // New page: start at the top (or at the section named in the address) and re-measure every trigger.
  useEffect(() => {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (!hash || !scrollToId(hash, true)) scrollToTop();
    const id = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(id);
  }, [pathname]);

  return null;
}
