"use client";

import { useRef, type RefObject } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

/** kept under its old name: entrances now settle without overshoot */
export const BOUNCE = "power3.out";
export { gsap, ScrollTrigger, SplitText, useGSAP };

/** how much lower (in % of its own height) each next character of a line starts, so a line rises as a wave */
const WAVE = 6;

/**
 * Headline split for the character rise.
 * Every element matched by `selector` (one authored headline line each) is split into characters,
 * each word gets its own mask, so lines that wrap on small screens still rise cleanly.
 * Returns the characters of each line, already pushed below their masks.
 */
export function splitHeadline(selector: string | Element[], scope?: Element | null): HTMLElement[][] {
  return gsap.utils.toArray<HTMLElement>(selector, scope).map(line => {
    const chars = SplitText.create(line, { type: "words,chars", mask: "words", wordsClass: "sx-word", charsClass: "sx-char" }).chars as HTMLElement[];
    chars.forEach((c, i) => gsap.set(c, { yPercent: 115 + i * WAVE }));
    return chars;
  });
}

/** Rises split headline lines: characters ride up as a wave, each line a beat after the one above. */
export function riseHeadline(lines: HTMLElement[][], vars: gsap.TimelineVars = {}) {
  const tl = gsap.timeline(vars);
  lines.forEach((chars, i) => tl.to(chars, { yPercent: 0, duration: 0.9, ease: "power4.out", stagger: 0.014 }, i * 0.08));
  return tl;
}

/**
 * Scroll reveals for everything inside `scope` that carries a data-reveal attribute:
 *  data-reveal="up"        slide up (default)
 *  data-reveal="lines"     headline: each .line-mask > span rises letter by letter
 *  data-reveal="text"      paragraph: each rendered line rises out of its own mask
 *  data-reveal="toss"      card: tossed in, lands with a small bounce
 *  data-reveal="toss-each" grid: every child card is tossed in, one after another
 *  data-reveal="pop"       scale in with bounce
 *  data-reveal="stagger"   direct children arrive one after another
 *  data-reveal="wipe"      colour-block wipe from the left
 */
export function useReveals<T extends HTMLElement = HTMLElement>(): RefObject<T | null> {
  const scope = useRef<T>(null);
  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.utils.toArray<HTMLElement>("[data-reveal]", scope.current).forEach(el => {
        const kind = el.dataset.reveal || "up";
        const st = { trigger: el, start: "top 94%", once: true };
        const toss = { y: 36, duration: 0.7, ease: "power3.out" };
        if (kind === "lines") {
          const lines = splitHeadline(".line-mask > span", el);
          gsap.set(el, { visibility: "visible" });
          riseHeadline(lines, { scrollTrigger: st });
          return;
        }
        gsap.set(el, { visibility: "visible" });
        if (kind === "text") {
          SplitText.create(el, {
            type: "lines", mask: "lines", linesClass: "sx-line", autoSplit: true,
            // returned so a re-split (resize, font swap) carries the progress over to the new lines
            onSplit: self => gsap.from(self.lines, { yPercent: 105, duration: 0.5, stagger: 0.06, ease: "power3.out", scrollTrigger: st }),
          });
        } else if (kind === "toss" || kind === "toss-each") {
          const targets = kind === "toss" ? [el] : [...el.children];
          gsap.timeline({ scrollTrigger: st })
            .from(targets, { ...toss, stagger: 0.12 })
            .from(targets, { autoAlpha: 0, duration: 0.5, ease: "power1.out", stagger: 0.12 }, 0);
        } else if (kind === "stagger") {
          gsap.from(el.children, { y: 50, autoAlpha: 0, duration: 0.55, stagger: 0.1, ease: BOUNCE, scrollTrigger: st });
        } else if (kind === "pop") {
          gsap.from(el, { y: 24, autoAlpha: 0, duration: 0.6, ease: BOUNCE, scrollTrigger: st });
        } else if (kind === "wipe") {
          gsap.from(el, { clipPath: "inset(0 100% 0 0)", duration: 0.8, ease: "power3.inOut", scrollTrigger: st });
        } else {
          gsap.from(el, { y: 40, autoAlpha: 0, duration: 0.55, ease: BOUNCE, scrollTrigger: st });
        }
      });
    });
    mm.add("(prefers-reduced-motion: reduce)", () => {
      gsap.set("[data-reveal]", { visibility: "visible" });
    });
  }, { scope });
  return scope;
}
