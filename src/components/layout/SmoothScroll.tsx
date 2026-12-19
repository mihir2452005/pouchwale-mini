"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type LocomotiveScroll from "locomotive-scroll";
import { closeCheckout, isCheckoutOpen, openCheckout } from "@/store/ui";
import { SECTIONS } from "@/lib/nav";

gsap.registerPlugin(ScrollTrigger);

let loco: LocomotiveScroll | null = null;
export const scrollToTop = () => (loco ? loco.scrollTo(0, { immediate: true }) : window.scrollTo(0, 0));
/** glide to a page position: smooth scroll when it runs, a plain jump for reduced motion */
export const scrollToY = (y: number) => (loco ? loco.scrollTo(y, { duration: 1.1 }) : window.scrollTo(0, y));
/** Height of the fixed top bar: every slide starts right under it and is exactly one screen tall below it. */
export const HEADER_H = 78;

/** Where the page rests: the top of each slide, then the very end (the footer). */
function stops() {
  const top = SECTIONS.map(([id]) => document.getElementById(id))
    .filter((el): el is HTMLElement => !!el)
    .map(el => Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - HEADER_H)));
  const end = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  return [...top, end].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
}
/** Snapping is on only on a page with the slides (not Your orders), and while every slide fits its screen
 *  (a phone held sideways is shorter than a slide's minimum height). */
const snapOn = () => {
  const els = SECTIONS.map(([id]) => document.getElementById(id));
  return els.some(Boolean) && els.every(el => !el || el.offsetHeight <= window.innerHeight - HEADER_H + 2);
};
const nearest = (list: number[], y: number) => list.reduce((best, v, i) => (Math.abs(v - y) < Math.abs(list[best] - y) ? i : best), 0);

/** glide to an element by id, right under the top bar. "checkout" opens the checkout panel. Returns false when there is no such element. */
export function scrollToId(id: string, immediate = false) {
  if (id === "checkout") { openCheckout(); return true; }
  const el = document.getElementById(id);
  if (!el) return false;
  // leaving the checkout panel: let it close and hand the scroll back first, then glide
  if (isCheckoutOpen()) { closeCheckout(); window.setTimeout(() => scrollToId(id, immediate), 80); return true; }
  const y = Math.max(0, el.getBoundingClientRect().top + window.scrollY - HEADER_H);
  if (loco) loco.scrollTo(y, immediate ? { immediate: true } : { duration: 1.1 });
  else window.scrollTo(0, y);
  return true;
}
/** pause smooth scrolling (e.g. while a full-screen overlay is open) */
export const lockScroll = (on: boolean) => (on ? loco?.stop() : loco?.start());

/* ---- one slide per scroll ---- */
let gliding = false;
let restAt = 0; // which stop the page last came to rest on
let quietAt = 0; // a wheel gesture (and a trackpad's coasting tail) must go quiet before the next one counts

function glideTo(y: number) {
  if (!loco) return window.scrollTo(0, y);
  gliding = true;
  loco.scrollTo(y, { duration: 0.95, force: true, onComplete: () => { gliding = false; restAt = nearest(stops(), window.scrollY); } });
  // safety: never stay stuck if the glide is interrupted
  window.setTimeout(() => { gliding = false; }, 1400);
}
function step(dir: number) {
  const s = stops(), y = window.scrollY;
  const k = nearest(s, y);
  // part-way between two stops: go to the next one in that direction
  const from = Math.abs(s[k] - y) <= 2 ? k : (dir > 0 ? (s[k] > y ? k - 1 : k) : (s[k] < y ? k + 1 : k));
  const to = Math.max(0, Math.min(s.length - 1, from + dir));
  if (s[to] !== y) glideTo(s[to]);
}
/** true when this box can still scroll further in the wheel's direction */
const canScroll = (el: HTMLElement, dy: number) =>
  el.scrollHeight > el.clientHeight + 1 && (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0);

/** Lenis hands every wheel gesture here first. Returning false keeps Lenis out of it. */
function slideWheel({ deltaY, event }: { deltaY: number; event: WheelEvent | TouchEvent }) {
  if (event.type !== "wheel" || (event as WheelEvent).ctrlKey) return true;
  const boxes = event.composedPath().filter((n): n is HTMLElement => n instanceof HTMLElement && n.hasAttribute("data-lenis-prevent"));
  // a box that scrolls on its own (a drawer, the menu) keeps its wheel while it has room to move that way.
  // An open dialog never passes the wheel on; any other box that is at its end (or has nothing to scroll) lets the page move.
  if (boxes.length) {
    if (boxes.some(b => canScroll(b, deltaY)) || boxes.some(b => b.getAttribute("role") === "dialog" || b.closest("[role=dialog]"))) return true;
    if (!loco?.lenisInstance || loco.lenisInstance.isStopped) return true;
    if (!snapOn()) { // not snapping: Lenis would ignore a marked box, so glide the page here
      if (event.cancelable) event.preventDefault();
      loco.lenisInstance.scrollTo(loco.lenisInstance.targetScroll + deltaY);
      return false;
    }
  }
  if (!loco?.lenisInstance || loco.lenisInstance.isStopped || !snapOn()) return true;
  if (event.cancelable) event.preventDefault();
  const now = performance.now();
  const fresh = now > quietAt;
  quietAt = now + 180;
  if (gliding || !fresh || Math.abs(deltaY) < 3) return false;
  step(Math.sign(deltaY));
  return false;
}

/**
 * For a box that must keep the wheel away from its own children (the 3D preview stops it reaching the camera):
 * moves the page exactly as a wheel anywhere else would, one slide or a smooth glide.
 */
export function pageWheel(e: WheelEvent) {
  const lenis = loco?.lenisInstance;
  if (!lenis || lenis.isStopped) return; // no smooth scroll: the browser scrolls the page itself
  if (slideWheel({ deltaY: e.deltaY, event: e }) === false) return;
  if (e.cancelable) e.preventDefault();
  lenis.scrollTo(lenis.targetScroll + e.deltaY);
}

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
        // a slightly heavier glide: lower lerp trails the wheel a little longer, the lower multiplier keeps long pages calm.
        // The wheel moves one whole slide per gesture (see slideWheel); boxes that scroll on their own keep their wheel.
        lenisOptions: { lerp: 0.08, smoothWheel: true, wheelMultiplier: 0.85, virtualScroll: slideWheel },
        scrollCallback: () => ScrollTrigger.update(),
        initCustomTicker: render => gsap.ticker.add(render),
        destroyCustomTicker: render => gsap.ticker.remove(render),
      });
      gsap.ticker.lagSmoothing(0);
      if (process.env.NODE_ENV !== "production") Object.assign(window, { gsap, ScrollTrigger, loco }); // dev debugging only
      ScrollTrigger.refresh();
    });

    return () => {
      destroyed = true;
      loco?.destroy();
      loco = null;
    };
  }, []);

  // Keys and the scrollbar: Page Down / Space / arrows step one slide; wherever a scroll stops, it settles on the nearest slide.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName) || !!t.closest("[data-lenis-prevent],[role=dialog]"));
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || typing(e.target) || !loco?.lenisInstance || loco.lenisInstance.isStopped || !snapOn()) return;
      const dir = ["PageDown", "ArrowDown"].includes(e.key) || (e.key === " " && !e.shiftKey) ? 1
        : ["PageUp", "ArrowUp"].includes(e.key) || (e.key === " " && e.shiftKey) ? -1 : 0;
      if (e.key === "Home" || e.key === "End") { e.preventDefault(); const s = stops(); glideTo(e.key === "Home" ? 0 : s[s.length - 1]); return; }
      if (!dir) return;
      e.preventDefault();
      step(dir);
    };
    let idle = 0;
    const onScroll = () => {
      clearTimeout(idle);
      idle = window.setTimeout(() => {
        const lenis = loco?.lenisInstance;
        if (!lenis || gliding || lenis.isStopped || lenis.isScrolling === "smooth" || !snapOn()) return;
        const s = stops(), y = window.scrollY;
        let k = nearest(s, y);
        // a short swipe away from where the page rested still means "the next slide" (or the one before)
        const from = s[Math.min(restAt, s.length - 1)];
        if (k === restAt && Math.abs(y - from) > window.innerHeight * 0.12) k = Math.max(0, Math.min(s.length - 1, k + Math.sign(y - from)));
        if (Math.abs(s[k] - y) > 2) glideTo(s[k]); else restAt = k;
      }, 220);
    };
    // a plain #checkout link (no click handler) still opens the checkout panel
    const onHash = () => { if (location.hash === "#checkout") openCheckout(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("scroll", onScroll); window.removeEventListener("hashchange", onHash); clearTimeout(idle); };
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
