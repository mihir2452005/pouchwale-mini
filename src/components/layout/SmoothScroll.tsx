"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { takeKept } from "@/store/keep";
import { closeCheckout, isCheckoutOpen, openCheckout } from "@/store/ui";

gsap.registerPlugin(ScrollTrigger);

/*
 * Scrolling is the browser's own: mouse wheel, trackpad, touch, keys and the scrollbar all behave as on any site.
 * This file only adds a smooth glide for the site's own links (menu, buttons) and holds the page still under overlays.
 */

/** Height of the fixed top bar: a glide to a section stops right under it. */
const headerH = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 78;
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const glide = (top: number, instant = false) =>
  window.scrollTo({ top: Math.max(0, top), behavior: instant || reduced() ? "instant" : "smooth" });

export const scrollToTop = () => glide(0, true);
/** glide to a page position (a plain jump for reduced motion) */
export const scrollToY = (y: number) => glide(y);

/** glide to an element by id, right under the top bar. "checkout" opens the checkout panel. Returns false when there is no such element. */
export function scrollToId(id: string, immediate = false) {
  if (id === "checkout") { openCheckout(); return true; }
  const el = document.getElementById(id);
  if (!el) return false;
  // leaving the checkout panel: let it close and give the page its scroll back first, then glide
  if (isCheckoutOpen()) { closeCheckout(); window.setTimeout(() => scrollToId(id, immediate), 80); return true; }
  glide(el.getBoundingClientRect().top + window.scrollY - headerH(), immediate);
  return true;
}

/** hold the page still while a full-screen overlay (menu, cart, checkout, legal) is open; the overlay scrolls on its own */
export const lockScroll = (on: boolean) => document.documentElement.classList.toggle("scroll-locked", on);

export default function SmoothScroll() {
  const pathname = usePathname();
  const first = useRef(true);

  useEffect(() => {
    if (!reduced()) document.documentElement.classList.add("motion-ok");
    // a plain #checkout link (no click handler) still opens the checkout panel
    const onHash = () => { if (location.hash === "#checkout") openCheckout(); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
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
    lockScroll(false);
    const hash = decodeURIComponent(location.hash.slice(1));
    // the page reloaded itself for an update: stay where the customer was
    const kept = first.current ? takeKept<{ y: number }>("page") : undefined;
    first.current = false;
    if (kept) glide(kept.y, true);
    else if (!hash || !scrollToId(hash, true)) scrollToTop();
    const id = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(id);
  }, [pathname]);

  return null;
}
